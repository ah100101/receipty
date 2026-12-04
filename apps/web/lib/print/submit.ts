import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { printJob } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import { linksToItsPage, type PrintDocument } from "@receipty/shared/print-document";
import type { PrinterGrantAuthority } from "./grants";
import { printJobView, type PrintJobView } from "./jobs";
import { encodeEscpos, PrintDocumentTooLongError, renderPrintDocument, type PhotoRasterCache } from "./render";

// Accepting a document is the only part of the print service that renders, so it lives apart
// from the reads that pages use.

export type PrintJobSubmission = { document: PrintDocument; idempotencyKey: string };
/**
 * A member's submission may carry its slip already laid out, so it is not rendered twice. Such a slip
 * cannot hide a message, because it was laid out before its job had an ID.
 */
type MemberSubmission = PrintJobSubmission & { escposBytes?: Buffer };
export type SubmitPrintJobResult =
  | { outcome: "created" | "replayed"; printJob: PrintJobView }
  | { outcome: "idempotency_key_reused" };

/** Who a job is accepted for. A script or MCP client submits through its grant. A member submits as themselves. */
type Submitter = { userId: string; ownershipPeriodId: string; printerGrantId: string | null };

/** An idempotency key belongs to the grant that used it, or to the member and printer when there is no grant. */
function sameSubmitterAndKey(submitter: Submitter, idempotencyKey: string) {
  return and(
    submitter.printerGrantId
      ? eq(printJob.printerGrantId, submitter.printerGrantId)
      : and(
          isNull(printJob.printerGrantId),
          eq(printJob.ownershipPeriodId, submitter.ownershipPeriodId),
          eq(printJob.submittedByUserId, submitter.userId),
        ),
    eq(printJob.idempotencyKey, idempotencyKey),
  );
}

async function findEarlierSubmission(
  submitter: Submitter,
  submission: PrintJobSubmission,
): Promise<SubmitPrintJobResult | null> {
  const [earlier] = await database()
    .select({
      ...printJobView,
      sameDocument: sql<boolean>`${printJob.document} = ${JSON.stringify(submission.document)}::jsonb`,
    })
    .from(printJob)
    .where(sameSubmitterAndKey(submitter, submission.idempotencyKey));
  if (!earlier) return null;
  const { sameDocument, ...earlierJob } = earlier;
  return sameDocument ? { outcome: "replayed", printJob: earlierJob } : { outcome: "idempotency_key_reused" };
}

async function acceptPrintJob(submitter: Submitter, submission: MemberSubmission): Promise<SubmitPrintJobResult> {
  const earlier = await findEarlierSubmission(submitter, submission);
  if (earlier) return earlier;
  // The ID is chosen before rendering, so a hidden message's code can open this job's page.
  const printJobId = randomUUID();
  const escposBytes = submission.escposBytes ?? encodeEscpos(await renderPrintDocument(submission.document, printJobId));
  const [created] = await database()
    .insert(printJob)
    .values({
      id: printJobId,
      ownershipPeriodId: submitter.ownershipPeriodId,
      submittedByUserId: submitter.userId,
      printerGrantId: submitter.printerGrantId,
      idempotencyKey: submission.idempotencyKey,
      document: submission.document,
      escposBytes,
      expiresAt: sql`now() + interval '7 days'`,
    })
    .onConflictDoNothing(
      submitter.printerGrantId
        ? { target: [printJob.printerGrantId, printJob.idempotencyKey] }
        : {
            target: [printJob.ownershipPeriodId, printJob.submittedByUserId, printJob.idempotencyKey],
            where: sql`${printJob.printerGrantId} IS NULL`,
          },
    )
    .returning(printJobView);
  if (created) return { outcome: "created", printJob: created };
  // Another request with the same key won the insert between the lookup and here.
  const winner = await findEarlierSubmission(submitter, submission);
  if (!winner) throw new Error("A print job with this idempotency key was inserted and then could not be read");
  return winner;
}

/**
 * Accepts a document for the grant's printer. The job is durable once this returns: the board
 * collects it on its next poll, within seven days. Repeating a key returns the first job.
 */
export function submitPrintJob(
  authority: PrinterGrantAuthority,
  submission: PrintJobSubmission,
): Promise<SubmitPrintJobResult> {
  return acceptPrintJob(authority, submission);
}

/**
 * Accepts a document a member prints on one of their own printers. Pass a slip rendered with renderSlip
 * as `{ ...slip, idempotencyKey }` to use its bytes. Null when the person is not a member of it.
 */
export async function submitPrintJobAsMember(
  actor: { userId: string },
  ownershipPeriodId: string,
  submission: MemberSubmission,
): Promise<SubmitPrintJobResult | null> {
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return null;
  return acceptPrintJob({ userId: actor.userId, ownershipPeriodId, printerGrantId: null }, submission);
}

/**
 * A document laid out for the printer once, ready to queue for any number of printers. A slip
 * rendered with its print job ID has a page that its codes open, so it is queued once, as that job.
 */
export type RenderedSlip = { document: PrintDocument; escposBytes: Buffer; printJobId?: string };

export async function renderSlip(
  document: PrintDocument,
  printJobId?: string,
  photoRasterCache?: PhotoRasterCache,
): Promise<RenderedSlip> {
  if (!printJobId && linksToItsPage(document.elements))
    throw new Error("A slip whose codes open its page is rendered with its print job ID.");
  return {
    document,
    escposBytes: encodeEscpos(await renderPrintDocument(document, printJobId, photoRasterCache)),
    printJobId,
  };
}

/**
 * Renders the longest version of a slip that fits on paper. `documentWith(count)` lays out the
 * first `count` of its lines, and the count halves until the slip is short enough to print.
 */
export async function renderLongestSlip(
  lineCount: number,
  documentWith: (count: number) => PrintDocument,
): Promise<RenderedSlip> {
  for (let count = lineCount; ; count = Math.floor(count / 2)) {
    try {
      return await renderSlip(documentWith(count));
    } catch (error) {
      if (!(error instanceof PrintDocumentTooLongError) || count === 0) throw error;
    }
  }
}

/**
 * Queues slips inside the caller's transaction, so what the app sends reaches every printer or none.
 * The caller has already checked that the person may print on each destination.
 * A slip that is not kept in history, such as an invitation, also prints during quiet hours.
 */
export async function queueSlips(
  transaction: DatabaseTransaction,
  slips: {
    slip: RenderedSlip;
    ownershipPeriodId: string;
    submittedByUserId: string;
    keptInHistory: boolean;
    messageId?: string;
    keepsakeId?: string;
  }[],
): Promise<{ ownershipPeriodId: string; printJobId: string }[]> {
  if (!slips.length) return [];
  return transaction
    .insert(printJob)
    .values(
      slips.map(({ slip, ownershipPeriodId, submittedByUserId, keptInHistory, messageId, keepsakeId }) => ({
        id: slip.printJobId,
        ownershipPeriodId,
        submittedByUserId,
        messageId,
        keepsakeId,
        document: keptInHistory ? slip.document : null,
        escposBytes: slip.escposBytes,
        expiresAt: sql`now() + interval '7 days'`,
      })),
    )
    .returning({ ownershipPeriodId: printJob.ownershipPeriodId, printJobId: printJob.id });
}

