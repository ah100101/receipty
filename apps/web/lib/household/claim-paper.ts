import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import QRCode from "qrcode";
import {
  deviceRegistration as registration,
  printJob,
  printerClaim as claim,
  printerMember as membership,
  printerOwnership as period,
} from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { serviceOrigin } from "@/lib/environment";
import { cancelPendingPrintJobs } from "@/lib/print/jobs";
import { randomSecret, secretHash } from "@/lib/secrets";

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

const slipLifetime = sql`now() + interval '30 minutes'`;

// The claim and the slip that carries its QR code commit together, so a claim always has paper on the way.
async function storeSlip(
  transaction: DatabaseTransaction,
  periodId: string,
  requestId: string,
  invitedBy: string | null,
) {
  const claimId = randomUUID();
  const secret = randomSecret();
  const path = invitedBy ? `/printers/${periodId}/member-invites/${claimId}` : "/claim/" + claimId;
  const heading = invitedBy ? "Share this printer" : "Make this printer yours";
  const receipt = claimReceipt(serviceOrigin() + path + "#" + secret, heading);
  const [slipJob] = await transaction
    .insert(printJob)
    .values({ ownershipPeriodId: periodId, escposBytes: receipt, expiresAt: slipLifetime })
    .returning({ id: printJob.id })
    .catch((error: unknown) => {
      // Drizzle errors echo bound parameters, and these bytes hold the one-time QR credential.
      const cause = error instanceof Error ? error.cause : null;
      const postgresCode = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "unknown";
      throw new Error(`Could not store the printer slip (Postgres error ${postgresCode})`);
    });
  await transaction.insert(claim).values({
    id: claimId,
    periodId,
    invitedBy,
    requestId,
    digest: secretHash(secret),
    expiresAt: slipLifetime,
    printJobId: slipJob.id,
  });
}

export async function issueMemberInvitation(periodId: string, userId: string, requestId: string) {
  return database().transaction(async (tx) => {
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
  return database().transaction(async (tx) => {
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
      .select({ id: claim.id, printJobId: claim.printJobId })
      .from(claim)
      .where(and(eq(claim.periodId, ownership.id), isNull(claim.invitedBy), isNull(claim.replacedAt)));
    if (current && !replacementRequest) return true;
    if (current) {
      await tx.update(claim).set({ replacedAt: sql`now()` }).where(eq(claim.id, current.id));
      if (current.printJobId) await cancelPendingPrintJobs(tx, [current.printJobId]);
    }
    await storeSlip(tx, ownership.id, replacementRequest ?? randomUUID(), null);
    return true;
  });
}
