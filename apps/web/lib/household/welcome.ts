import { and, eq, isNull, sql } from "drizzle-orm";
import { printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { PrintDocumentRenderError } from "@/lib/print/render";
import { queueSlips, renderSlip, type RenderedSlip } from "@/lib/print/submit";
import type { PrinterIdentity } from "./printer-identity";
import { readPrinterSettings, savePrinterIdentity } from "./printer-settings";
import { welcomeSlipDocument } from "./welcome-slip";

/** Null when the step finished, or why it could not. */
export type WelcomeRefusal = { reason: string } | null;

/**
 * Ends the welcome step. Saves the identity when one is given, then queues the welcome slip unless
 * it was queued before, so the slip prints once however often the step finishes.
 */
export async function finishWelcome(
  actor: { userId: string },
  printerId: string,
  identity: PrinterIdentity | null,
): Promise<WelcomeRefusal> {
  const printer = await readPrinterSettings(actor, printerId);
  if (!printer) return { reason: "You no longer have access to this printer." };
  let slip: RenderedSlip;
  try {
    // Rendering first refuses a name the slip font cannot print, such as an emoji, before it is saved.
    slip = await renderSlip(welcomeSlipDocument(identity ? identity.name.trim().toLowerCase() : printer.name));
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return { reason: "The printer can’t print some characters in this name. Try another name." };
  }
  if (identity && !(await savePrinterIdentity(actor, printerId, identity)))
    return { reason: "Could not save this printer." };
  await database().transaction(async (transaction) => {
    const [unqueued] = await transaction
      .update(printerOwnership)
      .set({ welcomeQueuedAt: sql`now()` })
      .where(and(eq(printerOwnership.id, printerId), isNull(printerOwnership.welcomeQueuedAt)))
      .returning({ id: printerOwnership.id });
    if (unqueued)
      await queueSlips(transaction, [
        { slip, ownershipPeriodId: printerId, submittedByUserId: actor.userId, keptInHistory: true },
      ]);
  });
  return null;
}
