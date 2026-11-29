import { and, desc, eq, exists, inArray, isNotNull, sql } from "drizzle-orm";
import { householdUser, printJob, printerGrant } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import type { PrintDocument } from "./document";
import type { PrinterGrantAuthority } from "./grants";
import { encodeEscpos, renderPrintDocument } from "./render";

export type PrintJobState = "pending" | "sending" | "usb_accepted" | "expired" | "canceled";

/** What a caller sees. A pending job reads as expired once its time is up, and as sending while the board holds a lease. */
const visibleState = sql<PrintJobState>`CASE
  WHEN ${printJob.state} <> 'pending' THEN ${printJob.state}
  WHEN ${printJob.expiresAt} <= now() THEN 'expired'
  WHEN ${printJob.leaseExpiresAt} > now() THEN 'sending'
  ELSE 'pending' END`;

const printJobView = {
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

export type PrintJobSubmission = { document: PrintDocument; idempotencyKey: string };
export type SubmitPrintJobResult =
  | { outcome: "created" | "replayed"; printJob: PrintJobView }
  | { outcome: "idempotency_key_reused" };

async function findEarlierSubmission(
  authority: PrinterGrantAuthority,
  submission: PrintJobSubmission,
): Promise<SubmitPrintJobResult | null> {
  const [earlier] = await database()
    .select({
      ...printJobView,
      sameDocument: sql<boolean>`${printJob.document} = ${JSON.stringify(submission.document)}::jsonb`,
    })
    .from(printJob)
    .where(
      and(
        eq(printJob.printerGrantId, authority.printerGrantId),
        eq(printJob.idempotencyKey, submission.idempotencyKey),
      ),
    );
  if (!earlier) return null;
  const { sameDocument, ...earlierJob } = earlier;
  return sameDocument ? { outcome: "replayed", printJob: earlierJob } : { outcome: "idempotency_key_reused" };
}

/**
 * Accepts a document for the grant's printer. The job is durable once this returns: the board
 * collects it on its next poll, within seven days. Repeating a key returns the first job.
 */
export async function submitPrintJob(
  authority: PrinterGrantAuthority,
  submission: PrintJobSubmission,
): Promise<SubmitPrintJobResult> {
  const earlier = await findEarlierSubmission(authority, submission);
  if (earlier) return earlier;
  const escposBytes = encodeEscpos(await renderPrintDocument(submission.document));
  const [created] = await database()
    .insert(printJob)
    .values({
      ownershipPeriodId: authority.ownershipPeriodId,
      submittedByUserId: authority.userId,
      printerGrantId: authority.printerGrantId,
      idempotencyKey: submission.idempotencyKey,
      document: submission.document,
      escposBytes,
      expiresAt: sql`now() + interval '7 days'`,
    })
    .onConflictDoNothing({ target: [printJob.printerGrantId, printJob.idempotencyKey] })
    .returning(printJobView);
  if (created) return { outcome: "created", printJob: created };
  // Another request with the same key won the insert between the lookup and here.
  const winner = await findEarlierSubmission(authority, submission);
  if (!winner) throw new Error("A print job with this idempotency key was inserted and then could not be read");
  return winner;
}

/** A job is readable only through the grant that created it. */
export async function readPrintJob(authority: PrinterGrantAuthority, printJobId: string): Promise<PrintJobView | null> {
  const [job] = await database()
    .select(printJobView)
    .from(printJob)
    .where(and(eq(printJob.id, printJobId), eq(printJob.printerGrantId, authority.printerGrantId)));
  return job ?? null;
}

/** The printer's latest jobs, for its members. Claim and invitation slips are left out. */
export function listRecentPrintJobs(actor: { userId: string }, ownershipPeriodId: string) {
  return database()
    .select({ ...printJobView, submittedByName: householdUser.name, connectionLabel: printerGrant.displayLabel })
    .from(printJob)
    .leftJoin(householdUser, eq(householdUser.id, printJob.submittedByUserId))
    .leftJoin(printerGrant, eq(printerGrant.id, printJob.printerGrantId))
    .where(
      and(
        eq(printJob.ownershipPeriodId, ownershipPeriodId),
        isNotNull(printJob.document),
        exists(memberPrinters(actor.userId, ownershipPeriodId)),
      ),
    )
    .orderBy(desc(printJob.createdAt), desc(printJob.id))
    .limit(20);
}

/** Stops slips the printer has not taken yet. A slip that already reached USB keeps its state. */
export async function cancelPendingPrintJobs(transaction: DatabaseTransaction, printJobIds: string[]) {
  if (!printJobIds.length) return;
  await transaction
    .update(printJob)
    .set({ state: "canceled", escposBytes: null })
    .where(and(inArray(printJob.id, printJobIds), eq(printJob.state, "pending")));
}
