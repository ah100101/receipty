import { and, eq, sql } from "drizzle-orm";
import { printJob } from "@/db/schema";
import { database } from "@/lib/database";
import type { PrintDocument } from "./document";
import type { PrinterGrantAuthority } from "./grants";
import { printJobView, type PrintJobView } from "./jobs";
import { encodeEscpos, renderPrintDocument } from "./render";

// Accepting a document is the only part of the print service that renders, so it lives apart
// from the reads that pages use.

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
