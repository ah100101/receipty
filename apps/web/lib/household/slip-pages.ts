import { and, eq, isNotNull } from "drizzle-orm";
import { message, printJob, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { keptOriginals } from "@/lib/media/media";
import type { PrintElement } from "@receipty/shared/print-document";
import { memberPrinters } from "./membership";
import { messageReadableBy } from "./messages";

// A slip's code opens /s/{printJobId}. The address holds no secret: the page opens only for people who
// can already see the slip in the app. Those are the people at the printer it printed on and, for a
// group message, the people in the group who may read it.

export type HiddenMessage = { label: string; message: string };
/** A photo whose slip links to its full-size original. `kept` is false once its 30 days are up. */
export type SlipPhoto = { mediaId: string; description: string; kept: boolean };

function hiddenMessagesIn(elements: readonly PrintElement[]): HiddenMessage[] {
  return elements.flatMap((element) => {
    if (element.type === "hidden") return [{ label: element.label, message: element.message }];
    if (element.type === "row" || element.type === "stack") return hiddenMessagesIn(element.children);
    return [];
  });
}

/**
 * What a slip's page shows: its hidden messages and full-size photos, for someone who may open it. Null
 * for anyone else, and for a slip that does not exist or has nothing to show, so the page never says which.
 */
export async function readSlipPage(actor: { userId: string }, printJobId: string) {
  const [slip] = await database()
    .select({
      document: printJob.document,
      ownershipPeriodId: printJob.ownershipPeriodId,
      messageId: printJob.messageId,
      printedAt: printJob.usbAcceptedAt,
      submittedAt: printJob.createdAt,
      printerName: printerOwnership.name,
    })
    .from(printJob)
    .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
    .where(and(eq(printJob.id, printJobId), isNotNull(printJob.document)));
  if (!slip?.document) return null;
  const allowed =
    slip.messageId !== null
      ? (
          await database()
            .select({ id: message.id })
            .from(message)
            .where(and(eq(message.id, slip.messageId), messageReadableBy(actor.userId)))
        ).length > 0
      : (await memberPrinters(actor.userId, slip.ownershipPeriodId)).length > 0;
  if (!allowed) return null;
  const hiddenMessages = hiddenMessagesIn(slip.document.elements);
  const linkedPhotos = slip.document.elements.flatMap((element) =>
    element.type === "photo" && element.fullSizeLink ? [{ mediaId: element.mediaId, description: element.description }] : [],
  );
  if (!hiddenMessages.length && !linkedPhotos.length) return null;
  const kept = await keptOriginals(linkedPhotos.map((photo) => photo.mediaId));
  const photos: SlipPhoto[] = linkedPhotos.map((photo) => ({ ...photo, kept: kept.has(photo.mediaId) }));
  return {
    printerName: slip.printerName,
    printedAt: slip.printedAt,
    submittedAt: slip.submittedAt,
    hiddenMessages,
    photos,
  };
}
