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

type QueryRunner = ReturnType<typeof database> | DatabaseTransaction;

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

async function findInvitableMemberPrinter(
  runner: QueryRunner,
  periodId: string,
  userId: string,
  options?: { lockPeriod?: boolean },
) {
  const baseQuery = runner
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
  const [printer] = options?.lockPeriod ? await baseQuery.for("update", { of: period }) : await baseQuery;
  return printer ?? null;
}

async function findEnrolledDevice(runner: QueryRunner, deviceId: string, options?: { lock?: boolean }) {
  const baseQuery = runner
    .select({ deviceId: registration.deviceId })
    .from(registration)
    .where(
      and(
        eq(registration.deviceId, deviceId),
        isNull(registration.revokedAt),
        isNotNull(registration.publicKey),
      ),
    );
  const [device] = options?.lock ? await baseQuery.for("update") : await baseQuery;
  return device ?? null;
}

async function findOpenOwnershipPeriod(runner: QueryRunner, deviceId: string, options?: { lock?: boolean }) {
  const baseQuery = runner
    .select({ id: period.id, firstMember: period.firstMember })
    .from(period)
    .where(and(eq(period.deviceId, deviceId), isNull(period.closedAt)));
  const [ownership] = options?.lock ? await baseQuery.for("update") : await baseQuery;
  return ownership ?? null;
}

async function findClaimByRequest(runner: QueryRunner, periodId: string, requestId: string) {
  const [existing] = await runner
    .select({ id: claim.id, issuer: claim.invitedBy })
    .from(claim)
    .where(and(eq(claim.periodId, periodId), eq(claim.requestId, requestId)));
  return existing ?? null;
}

async function findOpenClaim(runner: QueryRunner, periodId: string) {
  const [current] = await runner
    .select({
      id: claim.id,
      printJobId: claim.printJobId,
      unexpired: sql<boolean>`${claim.expiresAt} > now()`,
    })
    .from(claim)
    .where(and(eq(claim.periodId, periodId), isNull(claim.invitedBy), isNull(claim.replacedAt)));
  return current ?? null;
}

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
  const eligible = await findInvitableMemberPrinter(db, periodId, userId);
  if (!eligible) return false;
  const existing = await findClaimByRequest(db, periodId, requestId);
  if (existing) return existing.issuer === userId;

  const claimId = randomUUID();
  const secret = randomSecret();
  const url = `${serviceOrigin()}/printers/${periodId}/member-invites/${claimId}#${secret}`;
  const escposBytes = await renderSecretSlip(memberInviteSlipDocument(eligible, url, fullModeEnabled()));

  return db.transaction(async (tx) => {
    const lockedPrinter = await findInvitableMemberPrinter(tx, periodId, userId, { lockPeriod: true });
    if (!lockedPrinter) return false;
    const prior = await findClaimByRequest(tx, periodId, requestId);
    if (prior) return prior.issuer === userId;
    await storeRenderedSlip(tx, periodId, requestId, userId, { claimId, secret, escposBytes });
    return true;
  });
}

export async function issueClaim(deviceId: string, replacementRequest?: string) {
  const db = database();
  if (!(await findEnrolledDevice(db, deviceId))) return false;
  const openPeriod = await findOpenOwnershipPeriod(db, deviceId);
  if (openPeriod?.firstMember) return false;
  if (openPeriod) {
    if (replacementRequest) {
      if (await findClaimByRequest(db, openPeriod.id, replacementRequest)) return true;
    } else if ((await findOpenClaim(db, openPeriod.id))?.unexpired) {
      return true;
    }
  }

  const claimId = randomUUID();
  const secret = randomSecret();
  const escposBytes = await renderSecretSlip(claimSlipDocument(`${serviceOrigin()}/claim/${claimId}#${secret}`));

  return db.transaction(async (tx) => {
    if (!(await findEnrolledDevice(tx, deviceId, { lock: true }))) return false;
    const ownership = (await findOpenOwnershipPeriod(tx, deviceId, { lock: true })) ?? (await openOwnershipPeriod(tx, deviceId));
    if (ownership.firstMember) return false;
    if (replacementRequest && (await findClaimByRequest(tx, ownership.id, replacementRequest))) return true;
    const current = await findOpenClaim(tx, ownership.id);
    if (current?.unexpired && !replacementRequest) return true;
    if (current) {
      await tx.update(claim).set({ replacedAt: sql`now()` }).where(eq(claim.id, current.id));
      if (current.printJobId) await cancelPendingPrintJobs(tx, [current.printJobId]);
    }
    await storeRenderedSlip(tx, ownership.id, replacementRequest ?? randomUUID(), null, { claimId, secret, escposBytes });
    return true;
  });
}
