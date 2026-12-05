import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { PrintDocument } from "@receipty/shared/print-document";
import type { PrinterIdentity } from "@receipty/shared/printer-identity";
import {
  deviceRegistration as registration,
  printJob,
  printerClaim as claim,
  printerMember as membership,
  printerOwnership as period,
} from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { fullModeEnabled, serviceOrigin } from "@/lib/environment";
import { cancelPendingPrintJobs } from "@/lib/print/jobs";
import { encodeEscpos, renderPrintDocument } from "@/lib/print/render";
import { randomSecret, secretHash } from "@/lib/secrets";
import { openOwnershipPeriod } from "./ownership";

export function claimSlipDocument(url: string): PrintDocument {
  return {
    version: 1,
    theme: "message",
    frame: "corner-marks",
    elements: [
      { type: "heading", text: "Make this printer yours", style: "inverted", size: "small", align: "center" },
      { type: "caption", text: "Almost there · one quick scan", align: "center" },
      { type: "divider", style: "dashed" },
      {
        type: "text",
        text: "Switch your phone back to your regular Wi-Fi or cellular, then scan below to name your personal paper agent and save a passkey.",
      },
      { type: "qr", href: url, label: "Scan to claim", align: "center" },
      { type: "divider", style: "dotted" },
      { type: "caption", text: "Works once · expires in 30 minutes", align: "center" },
    ],
  };
}

export function memberInviteSlipDocument(
  printer: Pick<PrinterIdentity, "name" | "icon">,
  url: string,
  fullMode: boolean,
): PrintDocument {
  const description = fullMode
    ? `Scan with your phone to join ${printer.name}, share its groups, notes, and lists, and save a passkey.`
    : `Scan with your phone to share ${printer.name} and its print history, and save a passkey.`;
  return {
    version: 1,
    theme: "message",
    frame: "corner-marks",
    elements: [
      { type: "icon", icon: printer.icon, size: "small", align: "center" },
      { type: "heading", text: "Share this printer", style: "inverted", size: "small", align: "center" },
      { type: "caption", text: `Join ${printer.name} on Receipty`, align: "center" },
      { type: "divider", style: "dashed" },
      { type: "text", text: description },
      { type: "qr", href: url, label: "Scan to join", align: "center" },
      { type: "divider", style: "dotted" },
      { type: "caption", text: "Works once · expires in 30 minutes", align: "center" },
    ],
  };
}

async function renderSecretSlip(document: PrintDocument): Promise<Buffer> {
  try {
    return encodeEscpos(await renderPrintDocument(document));
  } catch {
    throw new Error("Could not render the printer slip");
  }
}

const slipLifetime = sql`now() + interval '30 minutes'`;

// The claim and the slip that carries its QR code commit together, so a claim always has paper on the way.
async function storeRenderedSlip(
  transaction: DatabaseTransaction,
  periodId: string,
  requestId: string,
  invitedBy: string | null,
  prepared: { claimId: string; secret: string; escposBytes: Buffer },
) {
  const [slipJob] = await transaction
    .insert(printJob)
    .values({ ownershipPeriodId: periodId, escposBytes: prepared.escposBytes, expiresAt: slipLifetime })
    .returning({ id: printJob.id })
    .catch((error: unknown) => {
      // Drizzle errors echo bound parameters, and these bytes hold the one-time QR credential.
      const cause = error instanceof Error ? error.cause : null;
      const postgresCode = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "unknown";
      throw new Error(`Could not store the printer slip (Postgres error ${postgresCode})`);
    });
  await transaction.insert(claim).values({
    id: prepared.claimId,
    periodId,
    invitedBy,
    requestId,
    digest: secretHash(prepared.secret),
    expiresAt: slipLifetime,
    printJobId: slipJob.id,
  });
}

export async function issueMemberInvitation(periodId: string, userId: string, requestId: string) {
  const db = database();
  const [eligible] = await db
    .select({ id: period.id, name: period.name, icon: period.icon })
    .from(period)
    .innerJoin(registration, eq(registration.deviceId, period.deviceId))
    .innerJoin(membership, and(eq(membership.periodId, period.id), eq(membership.userId, userId)))
    .where(
      and(
        eq(period.id, periodId),
        isNull(period.closedAt),
        isNull(registration.revokedAt),
        isNotNull(period.firstMember),
      ),
    );
  if (!eligible) return false;
  const [existing] = await db
    .select({ issuer: claim.invitedBy })
    .from(claim)
    .where(and(eq(claim.periodId, periodId), eq(claim.requestId, requestId)));
  if (existing) return existing.issuer === userId;

  const claimId = randomUUID();
  const secret = randomSecret();
  const url = `${serviceOrigin()}/printers/${periodId}/member-invites/${claimId}#${secret}`;
  const escposBytes = await renderSecretSlip(memberInviteSlipDocument(eligible, url, fullModeEnabled()));

  return db.transaction(async (tx) => {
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
    await storeRenderedSlip(tx, periodId, requestId, userId, { claimId, secret, escposBytes });
    return true;
  });
}

export async function issueClaim(deviceId: string, replacementRequest?: string) {
  const db = database();
  const [activeDevice] = await db
    .select({ deviceId: registration.deviceId })
    .from(registration)
    .where(
      and(
        eq(registration.deviceId, deviceId),
        isNull(registration.revokedAt),
        isNotNull(registration.publicKey),
      ),
    );
  if (!activeDevice) return false;
  const [openPeriod] = await db
    .select({ id: period.id, firstMember: period.firstMember })
    .from(period)
    .where(and(eq(period.deviceId, deviceId), isNull(period.closedAt)));
  if (openPeriod?.firstMember) return false;
  if (openPeriod) {
    if (replacementRequest) {
      const [previous] = await db
        .select({ id: claim.id })
        .from(claim)
        .where(and(eq(claim.periodId, openPeriod.id), eq(claim.requestId, replacementRequest)));
      if (previous) return true;
    } else {
      const [current] = await db
        .select({ id: claim.id })
        .from(claim)
        .where(and(eq(claim.periodId, openPeriod.id), isNull(claim.invitedBy), isNull(claim.replacedAt)));
      if (current) return true;
    }
  }

  const claimId = randomUUID();
  const secret = randomSecret();
  const escposBytes = await renderSecretSlip(claimSlipDocument(`${serviceOrigin()}/claim/${claimId}#${secret}`));

  return db.transaction(async (tx) => {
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
    ownership ??= await openOwnershipPeriod(tx, deviceId);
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
    await storeRenderedSlip(tx, ownership.id, replacementRequest ?? randomUUID(), null, { claimId, secret, escposBytes });
    return true;
  });
}
