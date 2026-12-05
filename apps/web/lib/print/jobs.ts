import { and, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { deviceRegistration, printJob, printerGrant, printerMember, printerOwnership } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import type { PrintDocument, PrintElement, PrintJobState } from "@receipty/shared/print-document";
import type { PrinterGrantAuthority } from "./grants";

/** Who a print operation acts for: an external grant (REST or OAuth MCP) or a member directly (built-in Eve). */
export type PrintCaller = { userId: string; ownershipPeriodId: string; printerGrantId: string | null };

export function memberPrintCaller(member: { userId: string; ownershipPeriodId: string }): PrintCaller {
  return { userId: member.userId, ownershipPeriodId: member.ownershipPeriodId, printerGrantId: null };
}

export type { PrintJobState };

/** What a caller sees. A pending job reads as expired once its time is up, and as sending while the board holds a lease. */
export const visibleState = sql<PrintJobState>`CASE
  WHEN ${printJob.state} <> 'pending' THEN ${printJob.state}
  WHEN ${printJob.expiresAt} <= now() THEN 'expired'
  WHEN ${printJob.leaseExpiresAt} > now() THEN 'sending'
  ELSE 'pending' END`;

/** The columns every caller-facing read of a job selects. */
export const printJobView = {
  id: printJob.id,
  state: visibleState,
  createdAt: printJob.createdAt,
  expiresAt: printJob.expiresAt,
  usbAcceptedAt: printJob.usbAcceptedAt,
};
export type PrintJobView = {
  id: string;
  state: PrintJobState;
  createdAt: Date;
  expiresAt: Date;
  usbAcceptedAt: Date | null;
};

export function serializeJobView(job: PrintJobView) {
  return {
    id: job.id,
    state: job.state,
    createdAt: job.createdAt.toISOString(),
    expiresAt: job.expiresAt.toISOString(),
    usbAcceptedAt: job.usbAcceptedAt?.toISOString() ?? null,
  };
}

export const notCancelableReason = {
  sending: "The printer is already downloading this print job, so it cannot be canceled.",
  usb_accepted: "This print job was already sent to the printer, so it cannot be canceled.",
  expired: "This print job has already expired.",
  canceled: "This print job was already canceled.",
  pending: "This print job could not be canceled.",
} as const;

export const alreadyDispatchedReason =
  "The printer has already started downloading this print job, so it can no longer be canceled.";

type QueryRunner = ReturnType<typeof database> | DatabaseTransaction;

/**
 * Verifies that the caller's printer ownership period is open, the board is not revoked, the
 * person is still a member, and (for a grant caller) the grant is active and unrevoked.
 * Pass `lockOwnership: true` inside a write transaction to serialize against concurrent ownership closure.
 */
export async function isCallerAuthorized(
  runner: QueryRunner,
  caller: PrintCaller,
  options?: { lockOwnership?: boolean },
): Promise<boolean> {
  const baseQuery = runner
    .select({ id: printerOwnership.id })
    .from(printerOwnership)
    .innerJoin(
      deviceRegistration,
      and(eq(deviceRegistration.deviceId, printerOwnership.deviceId), isNull(deviceRegistration.revokedAt)),
    )
    .innerJoin(
      printerMember,
      and(eq(printerMember.periodId, printerOwnership.id), eq(printerMember.userId, caller.userId)),
    );
  const query = caller.printerGrantId
    ? baseQuery
        .innerJoin(
          printerGrant,
          and(
            eq(printerGrant.id, caller.printerGrantId),
            eq(printerGrant.ownershipPeriodId, printerOwnership.id),
            eq(printerGrant.userId, caller.userId),
            isNull(printerGrant.revokedAt),
          ),
        )
        .where(and(eq(printerOwnership.id, caller.ownershipPeriodId), isNull(printerOwnership.closedAt)))
    : baseQuery.where(and(eq(printerOwnership.id, caller.ownershipPeriodId), isNull(printerOwnership.closedAt)));
  const rows = options?.lockOwnership ? await query.for("share", { of: printerOwnership }) : await query;
  return rows.length === 1;
}

/** Strips any URL fragment (such as keepsake, reply, or digest bearer secrets) from a QR link. */
function stripUrlFragment(href: string): string {
  const hashIndex = href.indexOf("#");
  return hashIndex === -1 ? href : href.slice(0, hashIndex);
}

function sanitizeElement(element: PrintElement, canRevealHidden: boolean): Record<string, unknown> {
  if (element.type === "qr") {
    return { ...element, href: stripUrlFragment(element.href) };
  }
  if (element.type === "hidden" && !canRevealHidden) {
    return {
      type: "hidden",
      label: element.label,
      ...(element.align ? { align: element.align } : {}),
      redacted: true,
    };
  }
  if (element.type === "row" || element.type === "stack") {
    return {
      ...element,
      children: element.children.map((child) => sanitizeElement(child, canRevealHidden)),
    };
  }
  return { ...element };
}

/**
 * Prepares a stored slip document to be read back by a tool or MCP client: removes bearer `#secret`
 * URL fragments from QR links (Photo Booth keepsakes, reply links, digest links) and redacts
 * `hidden` payloads when the reader is not the person who submitted the slip.
 */
export function sanitizePrintDocumentForRead(
  document: PrintDocument,
  options: { canRevealHidden: boolean },
): Record<string, unknown> {
  return {
    version: document.version,
    theme: document.theme,
    ...(document.frame ? { frame: document.frame } : {}),
    elements: document.elements.map((element) => sanitizeElement(element, options.canRevealHidden)),
  };
}

/** A job is readable only through the grant that created it (for REST script tokens). */
export async function readPrintJob(authority: PrinterGrantAuthority, printJobId: string): Promise<PrintJobView | null> {
  const [job] = await database()
    .select(printJobView)
    .from(printJob)
    .where(and(eq(printJob.id, printJobId), eq(printJob.printerGrantId, authority.printerGrantId)));
  return job ?? null;
}

export type CancelPrintJobResult =
  | { outcome: "canceled"; printJob: PrintJobView }
  | { outcome: "already_canceled"; printJob: PrintJobView }
  | { outcome: "already_dispatched"; printJob: PrintJobView }
  | { outcome: "not_cancelable"; printJob: PrintJobView }
  | { outcome: "unauthorized" }
  | { outcome: "not_found" };

/**
 * Cancels one pending print job that has never been leased to hardware.
 * External grants can only cancel jobs they created; members can only cancel their own non-group jobs.
 * Claim and invitation slips (whose document is null) can never be canceled here.
 */
export async function cancelPrinterPrintJob(caller: PrintCaller, printJobId: string): Promise<CancelPrintJobResult> {
  const scope = caller.printerGrantId
    ? eq(printJob.printerGrantId, caller.printerGrantId)
    : and(eq(printJob.submittedByUserId, caller.userId), isNull(printJob.messageId));

  return database().transaction(async (tx) => {
    if (!(await isCallerAuthorized(tx, caller))) return { outcome: "unauthorized" };
    const [canceled] = await tx
      .update(printJob)
      .set({ state: "canceled", escposBytes: null })
      .where(
        and(
          eq(printJob.id, printJobId),
          eq(printJob.ownershipPeriodId, caller.ownershipPeriodId),
          isNotNull(printJob.document),
          scope,
          eq(printJob.state, "pending"),
          gt(printJob.expiresAt, sql`now()`),
          isNull(printJob.leaseTokenHash),
        ),
      )
      .returning(printJobView);
    if (canceled) return { outcome: "canceled", printJob: canceled };

    const [existing] = await tx
      .select({ ...printJobView, leaseTokenHash: printJob.leaseTokenHash })
      .from(printJob)
      .where(
        and(
          eq(printJob.id, printJobId),
          eq(printJob.ownershipPeriodId, caller.ownershipPeriodId),
          isNotNull(printJob.document),
          scope,
        ),
      );
    if (!existing) return { outcome: "not_found" };
    const { leaseTokenHash, ...job } = existing;
    if (job.state === "canceled") return { outcome: "already_canceled", printJob: job };
    if (leaseTokenHash !== null && (job.state === "pending" || job.state === "sending"))
      return { outcome: "already_dispatched", printJob: job };
    return { outcome: "not_cancelable", printJob: job };
  });
}

/** Stops slips the printer has not taken yet. A slip that already reached USB keeps its state. */
export async function cancelPendingPrintJobs(transaction: DatabaseTransaction, printJobIds: string[]) {
  if (!printJobIds.length) return;
  await transaction
    .update(printJob)
    .set({ state: "canceled", escposBytes: null })
    .where(and(inArray(printJob.id, printJobIds), eq(printJob.state, "pending")));
}
