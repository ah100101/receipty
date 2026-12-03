import { and, eq, isNotNull } from "drizzle-orm";
import { printJob } from "@/db/schema";
import { database } from "@/lib/database";
import type { PrintElement } from "@/lib/print/document";
import { memberPrinters } from "./membership";

// A slip's code opens /s/{printJobId}. The address holds no secret: the page opens only for people
// at the printer the slip printed on, the same people who can see the printer in the app.

export type HiddenMessage = { label: string; message: string };

function hiddenMessagesIn(elements: readonly PrintElement[]): HiddenMessage[] {
  return elements.flatMap((element) => {
    if (element.type === "hidden") return [{ label: element.label, message: element.message }];
    if (element.type === "row" || element.type === "stack") return hiddenMessagesIn(element.children);
    return [];
  });
}

/**
 * A slip's hidden messages, for a person at the printer it printed on. Null for anyone else, and for
 * a slip that does not exist or hides nothing, so the page never says which.
 */
export async function readSlipPage(actor: { userId: string }, printJobId: string) {
  const [slip] = await database()
    .select({ document: printJob.document, ownershipPeriodId: printJob.ownershipPeriodId, printedAt: printJob.createdAt })
    .from(printJob)
    .where(and(eq(printJob.id, printJobId), isNotNull(printJob.document)));
  if (!slip?.document) return null;
  const [printer] = await memberPrinters(actor.userId, slip.ownershipPeriodId);
  if (!printer) return null;
  const hiddenMessages = hiddenMessagesIn(slip.document.elements);
  if (!hiddenMessages.length) return null;
  return { printerName: printer.name, printedAt: slip.printedAt, hiddenMessages };
}
