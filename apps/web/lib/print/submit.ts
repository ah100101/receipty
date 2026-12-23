import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { printJob } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { canonicalizePrintDocument, linksToItsPage, type PrintDocument } from "@receipty/shared/print-document";
import { isCallerAuthorized, memberPrintCaller, printJobView, type PrintCaller, type PrintJobView } from "./jobs";
import {
  assertPrintableMediaOwnedBy,
  encodeEscpos,
  PrintDocumentTooLongError,
  renderPrintDocument,
  type PhotoRasterCache,
} from "./render";

// Accepting a document is the only part of the print service that renders, so it lives apart
// from the reads that pages use.

export type PrintJobSubmission = { document: PrintDocument; idempotencyKey: string };
/**
 * A member's submission may carry its slip already laid out, so it is not rendered twice. Such a slip
 * cannot hide a message, because it was laid out before its job had an ID.
 */
type MemberSubmission = PrintJobSubmission & {
  escposBytes?: Buffer;
  readImageBytes?: (mediaId: string) => Promise<Buffer>;
};
export type SubmitPrintJobResult =
  | { outcome: "created" | "replayed"; printJob: PrintJobView }
  | { outcome: "idempotency_key_reused" };

/** Who a job is accepted for. A script or MCP client submits through its grant. A member submits as themselves. */
type Submitter = PrintCaller;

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
  runner: ReturnType<typeof database> | DatabaseTransaction,
  submitter: Submitter,
  submission: PrintJobSubmission,
): Promise<SubmitPrintJobResult | null> {
  const [earlier] = await runner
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

async function acceptPrintJob(
  submitter: Submitter,
  submission: MemberSubmission,
): Promise<SubmitPrintJobResult | null> {
  const canonicalSubmission: MemberSubmission = {
    ...submission,
    document: canonicalizePrintDocument(submission.document),
  };
  if (!(await isCallerAuthorized(database(), submitter))) return null;
  const earlier = await findEarlierSubmission(database(), submitter, canonicalSubmission);
  if (earlier) return earlier;
  await assertPrintableMediaOwnedBy({ userId: submitter.userId }, canonicalSubmission.document);
  // The ID is chosen before rendering, so a hidden message's code can open this job's page.
  const printJobId = randomUUID();
  const escposBytes =
    canonicalSubmission.escposBytes ??
    encodeEscpos(
      await renderPrintDocument(canonicalSubmission.document, printJobId, undefined, canonicalSubmission.readImageBytes),
    );
  return database().transaction(async (tx) => {
    // Re-check authorization atomically with a share lock on the ownership period so revocation,
    // leaving the printer, or a 30-second reset during rendering cannot commit a post-revocation job.
    if (!(await isCallerAuthorized(tx, submitter, { lockOwnership: true }))) return null;
    const [created] = await tx
      .insert(printJob)
      .values({
        id: printJobId,
        ownershipPeriodId: submitter.ownershipPeriodId,
        submittedByUserId: submitter.userId,
        printerGrantId: submitter.printerGrantId,
        idempotencyKey: canonicalSubmission.idempotencyKey,
        document: canonicalSubmission.document,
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
    const winner = await findEarlierSubmission(tx, submitter, canonicalSubmission);
    if (!winner) throw new Error("A print job with this idempotency key was inserted and then could not be read");
    return winner;
  });
}

/**
 * Accepts a document for a print caller (script token grant, OAuth MCP client, or printer member).
 * The job is durable once this returns: the board collects it on its next poll, within seven days.
 * Repeating a key returns the first job. Null when access was revoked before commit.
 */
export function submitPrintJob(
  caller: PrintCaller,
  submission: PrintJobSubmission,
): Promise<SubmitPrintJobResult | null> {
  return acceptPrintJob(caller, submission);
}

export async function findMemberPrintJobByKey(
  actor: { userId: string },
  ownershipPeriodId: string,
  idempotencyKey: string,
): Promise<(PrintJobView & { document: PrintDocument | null }) | null> {
  const [earlier] = await database()
    .select({ ...printJobView, document: printJob.document })
    .from(printJob)
    .where(sameSubmitterAndKey(memberPrintCaller({ userId: actor.userId, ownershipPeriodId }), idempotencyKey));
  return earlier ?? null;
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
  return acceptPrintJob(memberPrintCaller({ userId: actor.userId, ownershipPeriodId }), submission);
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
  readImageBytes?: (mediaId: string) => Promise<Buffer>,
): Promise<RenderedSlip> {
  const canonical = canonicalizePrintDocument(document);
  if (!printJobId && linksToItsPage(canonical.elements))
    throw new Error("A slip whose codes open its page is rendered with its print job ID.");
  return {
    document: canonical,
    escposBytes: encodeEscpos(await renderPrintDocument(canonical, printJobId, photoRasterCache, readImageBytes)),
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

