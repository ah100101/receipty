import { and, desc, eq, exists, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { householdUser, message, printJob, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import type { PrintDocument } from "@/lib/print/document";
import { visibleState } from "@/lib/print/jobs";
import { heldByQuietHours } from "@/lib/print/mailbox";
import { PrintDocumentRenderError } from "@/lib/print/render";
import { queueSlips, renderSlip } from "@/lib/print/submit";
import { readGroup } from "./groups";

// Messages. A person sends words to a group, to some of its printers, or to one person in it.
// One message is one row, and each destination printer gets one print job in the same transaction.

export const maximumMessageCharacters = 1000;
const feedPageSize = 30;

/** Who a message goes to: every printer in the group, a chosen few, or the printers of one person. */
export type MessageAudience =
  | { kind: "everyone" }
  | { kind: "printers"; printerIds: string[] }
  | { kind: "person"; userId: string };

/** The slip a message prints as. A slip for one person names them first, because printers are shared. */
function messageDocument(senderName: string, audience: string, body: string, forOnePerson: boolean): PrintDocument {
  return {
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: forOnePerson ? `For ${audience} · From ${senderName}` : `From ${senderName}` },
      { type: "caption", text: `To ${audience}` },
      { type: "divider" },
      { type: "text", text: body },
    ],
  };
}

export type SendMessageResult = { outcome: "sent" } | { outcome: "refused"; reason: string };

/**
 * Sends a message. `messageId` comes from the sender's browser, so sending again with the same ID
 * does nothing. The message and one job per destination printer are saved together.
 */
export async function sendMessage(
  actor: { userId: string; name: string },
  groupId: string,
  messageId: string,
  body: string,
  audience: MessageAudience,
): Promise<SendMessageResult> {
  const words = body.trim();
  if (!words || words.length > maximumMessageCharacters)
    return { outcome: "refused", reason: `Write 1 to ${maximumMessageCharacters} characters.` };
  const group = await readGroup(actor, groupId);
  if (!group) return { outcome: "refused", reason: "You are no longer in this group." };
  const addressedTo =
    audience.kind === "person"
      ? group.printers.flatMap((printer) => printer.members).find((member) => member.userId === audience.userId)
      : undefined;
  if (audience.kind === "person" && !addressedTo)
    return { outcome: "refused", reason: "That person is no longer in this group." };
  const destinations =
    audience.kind === "everyone"
      ? group.printers
      : audience.kind === "printers"
        ? group.printers.filter((printer) => audience.printerIds.includes(printer.id))
        : group.printers.filter((printer) => printer.members.some((member) => member.userId === audience.userId));
  if (!destinations.length) return { outcome: "refused", reason: "Choose at least one printer in this group." };
  const audienceLabel =
    addressedTo?.name ??
    (audience.kind === "everyone" ? group.name : destinations.map((printer) => printer.name).join(", "));
  let slip;
  try {
    slip = await renderSlip(messageDocument(actor.name, audienceLabel, words, Boolean(addressedTo)));
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return { outcome: "refused", reason: error.message };
  }
  await database().transaction(async (transaction) => {
    const saved = await transaction
      .insert(message)
      .values({
        id: messageId,
        groupId,
        senderUserId: actor.userId,
        audience: audience.kind,
        addressedToUserId: addressedTo?.userId,
        body: words,
      })
      .onConflictDoNothing({ target: message.id })
      .returning({ id: message.id });
    if (!saved.length) return;
    await queueSlips(
      transaction,
      destinations.map((printer) => ({
        slip,
        ownershipPeriodId: printer.id,
        submittedByUserId: actor.userId,
        keptInHistory: true,
        messageId,
      })),
    );
  });
  return { outcome: "sent" };
}

/** Where one printer's copy of a message has got to. */
export type FeedDelivery = {
  printer: { id: string; name: string; icon: string; color: string };
} & (
  | { outcome: "printed"; printedAt: Date }
  | { outcome: "napping"; quietEnd: string; timeZone: string }
  | { outcome: "queued" | "expired" | "canceled" }
);

export type FeedMessage = {
  id: string;
  senderName: string;
  /** The sender's printer in this group. Null once that printer has left. */
  senderPrinter: { icon: string; color: string } | null;
  addressedToName: string | null;
  body: string;
  createdAt: Date;
  document: PrintDocument;
  deliveries: FeedDelivery[];
};

export type FeedPage = { messages: FeedMessage[]; hasEarlier: boolean };

/**
 * One page of a group's messages, newest first, with where each slip has got to. `withUserId` asks
 * for the slips between the reader and that person instead. `beforeMessageId` asks for the page
 * that comes before that message. Null when the reader is not in the group.
 *
 * Who may read a message: everyone in the group when it went to the whole group, including people
 * who joined later. The sender and the people now at its printers when it went to chosen printers.
 * The sender and the person it is for when it is for one person.
 */
export async function listFeed(
  actor: { userId: string },
  groupId: string,
  { withUserId, beforeMessageId }: { withUserId?: string; beforeMessageId?: string } = {},
): Promise<FeedPage | null> {
  const group = await readGroup(actor, groupId);
  if (!group) return null;
  const wentToOneOfTheReadersPrinters = exists(
    database()
      .select({ found: sql`1` })
      .from(printJob)
      .innerJoin(printerMember, eq(printerMember.periodId, printJob.ownershipPeriodId))
      .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
      .where(
        and(
          eq(printJob.messageId, message.id),
          eq(printerMember.userId, actor.userId),
          isNull(printerOwnership.closedAt),
        ),
      ),
  );
  const cursor = alias(message, "cursor");
  const earlierThanTheCursor = beforeMessageId
    ? sql`(${message.createdAt}, ${message.id}) < (${database()
        .select({ createdAt: cursor.createdAt, id: cursor.id })
        .from(cursor)
        .where(and(eq(cursor.id, beforeMessageId), eq(cursor.groupId, groupId)))})`
    : undefined;
  const found = await database()
    .select({
      id: message.id,
      senderUserId: message.senderUserId,
      senderName: householdUser.name,
      addressedToUserId: message.addressedToUserId,
      body: message.body,
      createdAt: message.createdAt,
    })
    .from(message)
    .innerJoin(householdUser, eq(householdUser.id, message.senderUserId))
    .where(
      and(
        eq(message.groupId, groupId),
        withUserId
          ? and(
              eq(message.audience, "person"),
              or(
                and(eq(message.senderUserId, actor.userId), eq(message.addressedToUserId, withUserId)),
                and(eq(message.senderUserId, withUserId), eq(message.addressedToUserId, actor.userId)),
              ),
            )
          : or(
              eq(message.audience, "everyone"),
              and(
                eq(message.audience, "printers"),
                or(eq(message.senderUserId, actor.userId), wentToOneOfTheReadersPrinters),
              ),
            ),
        earlierThanTheCursor,
      ),
    )
    .orderBy(desc(message.createdAt), desc(message.id))
    .limit(feedPageSize + 1);
  const messages = found.slice(0, feedPageSize);
  if (!messages.length) return { messages: [], hasEarlier: false };
  const jobs = await database()
    .select({
      messageId: printJob.messageId,
      printerId: printerOwnership.id,
      printerName: printerOwnership.name,
      icon: printerOwnership.icon,
      color: printerOwnership.color,
      state: visibleState,
      printedAt: printJob.usbAcceptedAt,
      heldByQuietHours: sql<boolean>`${heldByQuietHours}`,
      quietEnd: printerOwnership.quietEnd,
      timeZone: printerOwnership.timeZone,
      document: printJob.document,
    })
    .from(printJob)
    .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
    .where(inArray(printJob.messageId, messages.map((entry) => entry.id)))
    .orderBy(printerOwnership.name, printerOwnership.id);
  const people = new Map(group.printers.flatMap((printer) => printer.members).map((member) => [member.userId, member.name]));
  const feed = messages.map((entry): FeedMessage => {
    const ownJobs = jobs.filter((job) => job.messageId === entry.id);
    const document = ownJobs[0]?.document;
    if (!document) throw new Error(`Message ${entry.id} has no print job that carries its slip.`);
    const senderPrinter = group.printers.find((printer) =>
      printer.members.some((member) => member.userId === entry.senderUserId),
    );
    return {
      id: entry.id,
      senderName: entry.senderName,
      senderPrinter: senderPrinter ? { icon: senderPrinter.icon, color: senderPrinter.color } : null,
      addressedToName: entry.addressedToUserId ? (people.get(entry.addressedToUserId) ?? "someone who left") : null,
      body: entry.body,
      createdAt: entry.createdAt,
      document,
      deliveries: ownJobs.map((job): FeedDelivery => {
        const printer = { id: job.printerId, name: job.printerName, icon: job.icon, color: job.color };
        if (job.state === "usb_accepted") {
          if (!job.printedAt) throw new Error(`Printed job for message ${entry.id} has no print time.`);
          return { printer, outcome: "printed", printedAt: job.printedAt };
        }
        if (job.state === "expired" || job.state === "canceled") return { printer, outcome: job.state };
        if (job.state === "pending" && job.heldByQuietHours) {
          if (!job.quietEnd || !job.timeZone) throw new Error(`Printer ${job.printerId} is quiet without quiet hours.`);
          return { printer, outcome: "napping", quietEnd: job.quietEnd, timeZone: job.timeZone };
        }
        return { printer, outcome: "queued" };
      }),
    };
  });
  return { messages: feed, hasEarlier: found.length > feedPageSize };
}
