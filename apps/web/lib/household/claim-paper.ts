import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { scopedRegistration } from "../../db/schema.ts";
import { deviceDatabase, randomSecret, secretHash } from "../device-store.ts";
import { printerScope, deviceOrigin } from "../printer-environment.ts";
import { queueRequest } from "../queue-request.ts";
import { tables } from "./store.ts";

const { claim, period, membership } = tables;
const registration = scopedRegistration(printerScope());

function claimReceipt(url: string, heading: string) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: "M" });
  const stride = 72; // The Rongta has 576 printable dots.
  const scale = Math.min(8, Math.floor((stride * 8) / (modules.size + 8)));
  const height = (modules.size + 8) * scale;
  const left = Math.floor((stride * 8 - modules.size * scale) / 2);
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < modules.size * scale; y++) {
    for (let x = 0; x < modules.size * scale; x++) {
      if (modules.get(Math.floor(y / scale), Math.floor(x / scale))) {
        const dot = left + x;
        pixels[(y + 4 * scale) * stride + (dot >> 3)] |= 128 >> dot % 8;
      }
    }
  }
  return Buffer.concat([
    Buffer.from("\x1b@" + heading + "\n\nScan with your phone to join.\n"),
    Buffer.from([0x1d, 0x76, 0x30, 0, stride, 0, height & 255, height >> 8]),
    pixels,
    Buffer.from("\n\n\n\x1dV\x00"),
  ]);
}

type Transaction = Parameters<Parameters<ReturnType<typeof deviceDatabase>["transaction"]>[0]>[0];

async function storeSlip(tx: Transaction, periodId: string, requestId: string, invitedBy: string | null) {
  const id = randomUUID();
  const secret = randomSecret();
  const path = invitedBy ? `/printers/${periodId}/member-invites/${id}` : "/claim/" + id;
  const heading = invitedBy ? "Share this printer" : "Make this printer yours";
  const receipt = claimReceipt(deviceOrigin() + path + "#" + secret, heading);
  await tx
    .insert(claim)
    .values({
      id,
      periodId,
      invitedBy,
      requestId,
      digest: secretHash(secret),
      expiresAt: sql`now() + interval '30 minutes'`,
      pendingReceipt: receipt.toString("base64"),
    })
    .catch(() => {
      // Drizzle errors contain the bound receipt bytes, including its one-time QR credential.
      throw new Error("Could not store the printer slip");
    });
}

export async function issueMemberInvitation(periodId: string, userId: string, requestId: string) {
  return deviceDatabase().transaction(async (tx) => {
    const [printer] = await tx
      .select({ id: period.id })
      .from(period)
      .innerJoin(registration, eq(registration.deviceId, period.deviceId))
      .where(
        and(
          eq(period.id, periodId),
          isNull(period.closedAt),
          isNull(registration.revokedAt),
          isNotNull(period.firstMember),
        ),
      )
      .for("update", { of: period });
    if (!printer) return false;
    const [issuer] = await tx
      .select({ id: membership.userId })
      .from(membership)
      .where(and(eq(membership.periodId, periodId), eq(membership.userId, userId)));
    if (!issuer) return false;
    const [prior] = await tx
      .select({ issuer: claim.invitedBy })
      .from(claim)
      .where(and(eq(claim.periodId, periodId), eq(claim.requestId, requestId)));
    if (prior) return prior.issuer === userId;
    await storeSlip(tx, periodId, requestId, userId);
    return true;
  });
}

export async function issueClaim(deviceId: string, replacementRequest?: string) {
  return deviceDatabase()
    .transaction(async (tx) => {
      const [device] = await tx
        .select()
        .from(registration)
        .where(
          and(
            eq(registration.deviceId, deviceId),
            isNull(registration.revokedAt),
            isNotNull(registration.publicKey),
          ),
        )
        .for("update");
      if (!device) return false;
      let [ownership] = await tx
        .select()
        .from(period)
        .where(and(eq(period.deviceId, deviceId), isNull(period.closedAt)))
        .for("update");
      if (!ownership) {
        [ownership] = await tx
          .insert(period)
          .values({ deviceId, name: "Printer " + deviceId.slice(0, 4).toUpperCase() })
          .returning();
      }
      if (ownership.firstMember) return false;
      if (replacementRequest) {
        const [previous] = await tx
          .select({ id: claim.id })
          .from(claim)
          .where(and(eq(claim.periodId, ownership.id), eq(claim.requestId, replacementRequest)));
        if (previous) return true;
      }
      const [current] = await tx
        .select({ id: claim.id })
        .from(claim)
        .where(and(eq(claim.periodId, ownership.id), isNull(claim.invitedBy), isNull(claim.replacedAt)));
      if (current && !replacementRequest) return true;
      if (current)
        await tx
          .update(claim)
          .set({ replacedAt: new Date(), pendingReceipt: null })
          .where(eq(claim.id, current.id));
      await storeSlip(tx, ownership.id, replacementRequest ?? randomUUID(), null);
      return true;
    })
    .catch((error: unknown) => {
      // A Drizzle write error can include the QR raster in its bound parameters.
      const cause = error instanceof Error ? error.cause : null;
      const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
      throw new Error(
        "Could not store the printer claim" + (/^[A-Z0-9]{5}$/.test(code) ? " (Postgres " + code + ")" : ""),
      );
    });
}

export async function publishPendingClaim(deviceId: string, publish = queueRequest) {
  const db = deviceDatabase();
  const pendingForDevice = and(
    eq(period.deviceId, deviceId),
    isNull(period.closedAt),
    or(isNull(period.firstMember), isNotNull(claim.invitedBy)),
    isNull(claim.replacedAt),
    isNull(claim.redeemedBy),
    isNotNull(claim.pendingReceipt),
  );
  const [candidate] = await db
    .select({ id: claim.id })
    .from(claim)
    .innerJoin(period, eq(claim.periodId, period.id))
    .where(pendingForDevice)
    .orderBy(claim.expiresAt, claim.id)
    .limit(1);
  if (!candidate) return;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(claim)
      .where(and(eq(claim.id, candidate.id), isNotNull(claim.pendingReceipt)))
      .for("update");
    if (!row?.pendingReceipt) return;
    const seconds = Math.floor((row.expiresAt.getTime() - Date.now()) / 1000);
    if (seconds > 0) {
      const result = await publish(deviceId, "", {
        method: "POST",
        body: new Uint8Array(Buffer.from(row.pendingReceipt, "base64")),
        headers: {
          "Content-Type": "application/octet-stream",
          "Vqs-Retention-Seconds": String(Math.max(60, seconds)),
          "Vqs-Idempotency-Key": row.id,
        },
      });
      if (![201, 202].includes(result.status))
        throw new Error("Claim publication returned HTTP " + result.status);
    }
    await tx.update(claim).set({ pendingReceipt: null }).where(eq(claim.id, row.id));
  });
}
