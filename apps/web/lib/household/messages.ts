import { randomUUID } from "node:crypto";
import { and, desc, eq, exists, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  deviceRegistration,
  groupPrinter,
  householdUser,
  keepsake,
  message,
  messageReply,
  printJob,
  printerMember,
  printerOwnership,
} from "@/db/schema";
import { database } from "@/lib/database";
import type { PrintDocument, PrintElement } from "@receipty/shared/print-document";
import { deliveryColumns, deliveryOf, type Delivery } from "@/lib/print/delivery";
import { PrintDocumentRenderError, type PhotoRasterCache } from "@/lib/print/render";
import { queueSlips, renderSlip, type RenderedSlip } from "@/lib/print/submit";
import { ownUnexpiredPhoto, photoElement, type PhotoChoice } from "@/lib/media/media";
import { randomSecret, secretHash } from "@/lib/secrets";
import { readGroup, type GroupWithPrinters } from "./groups";
import type { MessageAudience } from "@receipty/shared/message-audience";
import { maximumMessageCharacters, type replyWindowHours } from "@receipty/shared/message-limits";
import { notifySlipRecipients } from "./push-notifications";
import { replyElements, replyWindowOpen, stripPaperReplyQr } from "./replies";

// Messages. A person sends words to a group, to some of its printers, or to one person in it.
// One message is one row, and each destination printer gets one print job in the same transaction.

const feedPageSize = 30;

/** A reply window the sender chose, and the sender's time zone for printers that have none. */
export type ReplyWindow = { hours: (typeof replyWindowHours)[number]; senderTimeZone: string };

/** The slip a message prints as. A slip for one person names them first, because printers are shared. */
function messageDocument(
  senderName: string,
  audience: string,
  body: string,
  photo: PrintElement | null,
  forOnePerson: boolean,
  closing: PrintElement[],
): PrintDocument {
  return {
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: forOnePerson ? `For ${audience} · From ${senderName}` : `From ${senderName}` },
      { type: "caption", text: `To ${audience}` },
      { type: "divider" },
      ...(photo ? [photo] : []),
      ...(body ? [{ type: "text", text: body } as const] : []),
      ...closing,
    ],
  };
}

export type SendMessageResult = { outcome: "sent" } | { outcome: "refused"; reason: string };

/** Which of the group's printers a message goes to, and the words the slip uses for them. */
export function resolveAudience(group: GroupWithPrinters, audience: MessageAudience) {
  const addressedTo =
    audience.kind === "person"
      ? group.printers.flatMap((printer) => printer.members).find((member) => member.userId === audience.userId)
      : undefined;
  const destinations =
    audience.kind === "everyone"
      ? group.printers
      : audience.kind === "printers"
        ? group.printers.filter((printer) => audience.printerIds.includes(printer.id))
        : group.printers.filter((printer) => printer.members.some((member) => member.userId === audience.userId));
  const audienceLabel =
    addressedTo?.name ??
    (audience.kind === "everyone" ? group.name : destinations.map((printer) => printer.name).join(", "));
  return { addressedTo, destinations, audienceLabel };
}

/** Where a message would go, for the card on which a person approves Eve's draft. Null when it cannot go. */
export async function describeMessageAudience(
  actor: { userId: string },
  groupId: string,
  audience: MessageAudience,
): Promise<{ groupName: string; audienceLabel: string; printerCount: number } | null> {
  const group = await readGroup(actor, groupId);
  if (!group) return null;
  const { addressedTo, destinations, audienceLabel } = resolveAudience(group, audience);
  if (!destinations.length || (audience.kind === "person" && !addressedTo)) return null;
  return { groupName: group.name, audienceLabel, printerCount: destinations.length };
}

/**
 * Sends a message. `messageId` comes from the sender's browser, so sending again with the same ID
 * does nothing. The message and one job per destination printer are saved together. With a reply
 * window, each slip ends with its deadline and a code to reply, and the replies print as a digest
 * on the sender's printer in the group.
 */
export async function sendMessage(
  actor: { userId: string; name: string },
  groupId: string,
  messageId: string,
  body: string,
  audience: MessageAudience,
  replyWindow: ReplyWindow | null,
  photo: PhotoChoice | null = null,
): Promise<SendMessageResult> {
  const words = body.trim();
  if ((!words && !photo) || words.length > maximumMessageCharacters)
    return { outcome: "refused", reason: `Add a photo or write up to ${maximumMessageCharacters} characters.` };
  const keptPhoto = photo && (await ownUnexpiredPhoto(actor, photo));
  if (photo && !keptPhoto) return { outcome: "refused", reason: "This photo has expired. Take it again." };
  const photoOnSlip = photo && keptPhoto ? photoElement(photo, `Photo from ${actor.name}`, keptPhoto.fullSizeKept) : null;
  const group = await readGroup(actor, groupId);
  if (!group) return { outcome: "refused", reason: "You are no longer in this group." };
  const { addressedTo, destinations, audienceLabel } = resolveAudience(group, audience);
  if (audience.kind === "person" && !addressedTo)
    return { outcome: "refused", reason: "That person is no longer in this group." };
  if (!destinations.length) return { outcome: "refused", reason: "Choose at least one printer in this group." };
  const senderPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === actor.userId));
  if (!senderPrinter) throw new Error(`${actor.userId} reads group ${groupId} without a printer in it.`);
  const replies = replyWindow && {
    deadline: new Date(Date.now() + replyWindow.hours * 3_600_000),
    secret: randomSecret(),
    senderTimeZone: replyWindow.senderTimeZone,
  };
  // A deadline prints in each printer's own time zone, so printers in different zones get different slips.
  // A full-size photo's code opens the page of the slip it is on, so each printer's copy is its own.
  const ownPagePerCopy = Boolean(photoOnSlip?.fullSizeLink);
  const photoRasterCache: PhotoRasterCache = new Map();
  const renderedByTimeZone = new Map<string, RenderedSlip>();
  const deliveries: { ownershipPeriodId: string; slip: RenderedSlip }[] = [];
  try {
    for (const printer of destinations) {
      const timeZone = replies ? (printer.timeZone ?? replies.senderTimeZone) : "";
      let slip = ownPagePerCopy ? undefined : renderedByTimeZone.get(timeZone);
      if (!slip) {
        const closing = replies ? replyElements(messageId, replies.secret, replies.deadline, timeZone) : [];
        const document = messageDocument(actor.name, audienceLabel, words, photoOnSlip, Boolean(addressedTo), closing);
        slip = await renderSlip(document, ownPagePerCopy ? randomUUID() : undefined, photoRasterCache);
        if (!ownPagePerCopy) renderedByTimeZone.set(timeZone, slip);
      }
      deliveries.push({ ownershipPeriodId: printer.id, slip });
    }
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return { outcome: "refused", reason: error.message };
  }
  // A retried send finds its message already saved, and neither prints nor notifies again.
  let newlySent = false;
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
        photoMediaId: photo?.mediaId ?? null,
        replyDeadline: replies ? replies.deadline : null,
        replySecretHash: replies ? secretHash(replies.secret) : null,
        digestOwnershipPeriodId: replies ? senderPrinter.id : null,
      })
      .onConflictDoNothing({ target: message.id })
      .returning({ id: message.id });
    if (!saved.length) return;
    await queueSlips(
      transaction,
      deliveries.map(({ ownershipPeriodId, slip }) => ({
        slip,
        ownershipPeriodId,
        submittedByUserId: actor.userId,
        keptInHistory: true,
        messageId,
      })),
    );
    newlySent = true;
  });
  if (newlySent)
    notifySlipRecipients({
      senderUserId: actor.userId,
      senderName: actor.name,
      groupId,
      printerIds: destinations.map((printer) => printer.id),
      addressedToUserId: addressedTo?.userId ?? null,
      what: photo ? "a photo" : "a receipt",
    });
  return { outcome: "sent" };
}

/** Where one printer's copy of a message has got to. */
export type FeedDelivery = { printer: { id: string; name: string; icon: string; color: string }; delivery: Delivery };

export type FeedMessage = {
  id: string;
  senderName: string;
  senderPhotoMediaId: string | null;
  /** The sender's printer in this group. Null once that printer has left. */
  senderPrinter: { icon: string; color: string } | null;
  addressedToName: string | null;
  body: string;
  createdAt: Date;
  document: PrintDocument;
  deliveries: FeedDelivery[];
  /** Set when the slip takes replies. */
  replyWindow: { closesAt: Date; open: boolean; replyCount: number } | null;
  /** True for a message that shares another message's reply digest. */
  sharesDigest: boolean;
  /** Set for a Photo Booth strip. Its photos are gone once its owner deletes them. */
  boothKeepsake: { id: string; deleted: boolean } | null;
};

/** A printer joining the group, shown as one line in the group's feed. */
export type FeedEvent = { printerId: string; printerName: string; joinedAt: Date };

/** `events` fall within the page's time range. The oldest page, and an empty feed, show every earlier event. */
export type FeedPage = { messages: FeedMessage[]; events: FeedEvent[]; hasEarlier: boolean };

/**
 * Whether a person may read a message on screen. They must be in its group through one of their
 * printers. A message to the whole group is for everyone in it, including people who joined later.
 * A message to chosen printers is for its sender and the people now at those printers. A message
 * to one person is for its sender and that person.
 */
export function messageReadableBy(userId: string) {
  const atAPrinter = (periodColumn: typeof printJob.ownershipPeriodId | typeof groupPrinter.ownershipPeriodId) =>
    and(
      eq(printerMember.periodId, periodColumn),
      eq(printerMember.userId, userId),
      isNull(printerOwnership.closedAt),
    );
  const inTheGroup = inArray(
    message.groupId,
    database()
      .select({ groupId: groupPrinter.groupId })
      .from(groupPrinter)
      .innerJoin(printerOwnership, eq(printerOwnership.id, groupPrinter.ownershipPeriodId))
      .innerJoin(printerMember, atAPrinter(groupPrinter.ownershipPeriodId)),
  );
  const wentToOneOfTheirPrinters = exists(
    database()
      .select({ found: sql`1` })
      .from(printJob)
      .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
      .innerJoin(printerMember, atAPrinter(printJob.ownershipPeriodId))
      .where(eq(printJob.messageId, message.id)),
  );
  return and(
    inTheGroup,
    or(
      eq(message.audience, "everyone"),
      and(eq(message.audience, "printers"), or(eq(message.senderUserId, userId), wentToOneOfTheirPrinters)),
      and(eq(message.audience, "person"), or(eq(message.senderUserId, userId), eq(message.addressedToUserId, userId))),
    ),
  );
}

/**
 * One page of a group's messages, newest first, with where each slip has got to and the printers that
 * joined in the same stretch of time. `group` is the reader's group as readGroup returned it, which
 * checked that they are in it. `withUserId` asks for the slips between the reader and that person
 * instead, with no events. `beforeMessageId` asks for the page that comes before that message.
 * Each message shows only to people who may read it (see messageReadableBy).
 */
export async function listFeed(
  actor: { userId: string },
  group: GroupWithPrinters,
  { withUserId, beforeMessageId }: { withUserId?: string; beforeMessageId?: string } = {},
): Promise<FeedPage> {
  const groupId = group.id;
  const cursor = alias(message, "cursor");
  const earlierThanTheCursor = beforeMessageId
    ? sql`(${message.createdAt}, ${message.id}) < (${database()
        .select({ createdAt: cursor.createdAt, id: cursor.id })
        .from(cursor)
        .where(and(eq(cursor.id, beforeMessageId), eq(cursor.groupId, groupId)))})`
    : undefined;
  const createdAtOf = (messageId: string) =>
    database()
      .select({ createdAt: cursor.createdAt })
      .from(cursor)
      .where(and(eq(cursor.id, messageId), eq(cursor.groupId, groupId)));
  const found = await database()
    .select({
      id: message.id,
      senderUserId: message.senderUserId,
      senderName: householdUser.name,
      senderPhotoMediaId: householdUser.image,
      addressedToUserId: message.addressedToUserId,
      body: message.body,
      createdAt: message.createdAt,
      replyDeadline: message.replyDeadline,
      replyWindowOpen,
      replyCount: sql<number>`(SELECT count(*) FROM ${messageReply} WHERE ${messageReply.messageId} = ${message.id})`.mapWith(Number),
      sharesDigestOfMessageId: message.sharesDigestOfMessageId,
      keepsakeId: keepsake.id,
      keepsakeDeleted: sql<boolean>`${keepsake.deletedAt} IS NOT NULL`,
    })
    .from(message)
    .innerJoin(householdUser, eq(householdUser.id, message.senderUserId))
    .leftJoin(keepsake, eq(keepsake.messageId, message.id))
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
          : and(messageReadableBy(actor.userId), ne(message.audience, "person")),
        earlierThanTheCursor,
      ),
    )
    .orderBy(desc(message.createdAt), desc(message.id))
    .limit(feedPageSize + 1);
  const messages = found.slice(0, feedPageSize);
  const hasEarlier = found.length > feedPageSize;
  // A page's events run from its oldest message, or from the start on the oldest page, up to the
  // message the page comes before, or to now on the latest page.
  const [joined, jobs] = await Promise.all([
    withUserId
      ? []
      : database()
          .select({ printerId: printerOwnership.id, printerName: printerOwnership.name, joinedAt: groupPrinter.joinedAt })
          .from(groupPrinter)
          .innerJoin(printerOwnership, eq(printerOwnership.id, groupPrinter.ownershipPeriodId))
          .where(
            and(
              eq(groupPrinter.groupId, groupId),
              isNotNull(groupPrinter.joinedAt),
              hasEarlier ? sql`${groupPrinter.joinedAt} >= (${createdAtOf(messages.at(-1)!.id)})` : undefined,
              beforeMessageId ? sql`${groupPrinter.joinedAt} < (${createdAtOf(beforeMessageId)})` : undefined,
            ),
          ),
    messages.length
      ? database()
          .select({
            id: printJob.id,
            messageId: printJob.messageId,
            printerId: printerOwnership.id,
            printerName: printerOwnership.name,
            icon: printerOwnership.icon,
            color: printerOwnership.color,
            ...deliveryColumns,
            document: sql<PrintDocument | null>`CASE WHEN row_number() OVER (PARTITION BY ${printJob.messageId} ORDER BY ${printerOwnership.name}, ${printerOwnership.id}, ${printJob.id}) = 1 THEN ${printJob.document} END`,
          })
          .from(printJob)
          .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
          .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
          .where(inArray(printJob.messageId, messages.map((entry) => entry.id)))
          .orderBy(printerOwnership.name, printerOwnership.id, printJob.id)
      : [],
  ]);
  const events = joined.flatMap(({ joinedAt, ...event }): FeedEvent[] => (joinedAt ? [{ ...event, joinedAt }] : []));
  const people = new Map(group.printers.flatMap((printer) => printer.members).map((member) => [member.userId, member.name]));
  const feed = messages.map((entry): FeedMessage => {
    const ownJobs = jobs.filter((job) => job.messageId === entry.id);
    const document = ownJobs.find((job) => job.document)?.document;
    if (!document) throw new Error(`Message ${entry.id} has no print job that carries its slip.`);
    const senderPrinter = group.printers.find((printer) =>
      printer.members.some((member) => member.userId === entry.senderUserId),
    );
    return {
      id: entry.id,
      senderName: entry.senderName,
      senderPhotoMediaId: entry.senderPhotoMediaId,
      senderPrinter: senderPrinter ? { icon: senderPrinter.icon, color: senderPrinter.color } : null,
      addressedToName: entry.addressedToUserId ? (people.get(entry.addressedToUserId) ?? "someone who left") : null,
      body: entry.body,
      createdAt: entry.createdAt,
      document: stripPaperReplyQr(document),
      replyWindow: entry.replyDeadline
        ? { closesAt: entry.replyDeadline, open: entry.replyWindowOpen, replyCount: entry.replyCount }
        : null,
      sharesDigest: entry.sharesDigestOfMessageId !== null,
      boothKeepsake: entry.keepsakeId ? { id: entry.keepsakeId, deleted: entry.keepsakeDeleted } : null,
      deliveries: ownJobs.map((job) => ({
        printer: { id: job.printerId, name: job.printerName, icon: job.icon, color: job.color },
        delivery: deliveryOf(job),
      })),
    };
  });
  return { messages: feed, events, hasEarlier };
}
