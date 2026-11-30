import { and, asc, eq, exists, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  groupPrinter,
  householdUser,
  message,
  messageReply,
  printJob,
  printerGroup,
  printerMember,
  printerOwnership,
} from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { serviceOrigin } from "@/lib/environment";
import { printDocumentLimits, type PrintDocument, type PrintElement } from "@/lib/print/document";
import { queueSlips, renderSlip } from "@/lib/print/submit";
import { randomSecret, secretHash } from "@/lib/secrets";
import { readGroup } from "./groups";
import { maximumReplyCharacters } from "./message-limits";
import { timeZoneLabel } from "./printer-identity";

// Paper replies. A message can take replies until a deadline. Each person at a printer it went to
// can reply once, from the code on their slip. Once the window closes, the replies print together
// as a digest at the sender's printer, and the sender can share that digest with the group.
//
// The window closes when the sender's printer first asks for paper after the deadline. The digest
// has no effect until that printer can print it, and the state lives in Postgres, so a poll that
// is missed is caught by the next one. Replies check the deadline against the database clock.

/** The window is open until the deadline, and until the digest has been made, whichever is first. */
export const replyWindowOpen = sql<boolean>`(${message.replyDeadline} > now() AND ${message.repliesClosedAt} IS NULL)`;

/** True when the person belongs, now, to a printer the message went to. */
const atADestinationPrinter = (userId: string, messageId: string) =>
  exists(
    database()
      .select({ found: sql`1` })
      .from(printJob)
      .innerJoin(printerMember, and(eq(printerMember.periodId, printJob.ownershipPeriodId), eq(printerMember.userId, userId)))
      .innerJoin(printerOwnership, and(eq(printerOwnership.id, printJob.ownershipPeriodId), isNull(printerOwnership.closedAt)))
      .where(eq(printJob.messageId, messageId)),
  );

/** "Mon 4:00 PM Chicago time". Paper outlives the moment it printed, so it names the day and the zone. */
function paperDeadline(deadline: Date, timeZone: string) {
  const clock = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "numeric", minute: "2-digit" });
  return `${clock.format(deadline)} ${timeZoneLabel(timeZone)}`;
}

/** The last lines of a slip that takes replies: its deadline, then the code that opens the reply page. */
export function replyElements(messageId: string, replySecret: string, deadline: Date, timeZone: string): PrintElement[] {
  return [
    { type: "tag", text: `Replies until ${paperDeadline(deadline, timeZone)}` },
    { type: "qr", href: `${serviceOrigin()}/reply/${messageId}#${replySecret}`, label: "Scan to reply" },
  ];
}

export type ReplySlip = {
  senderName: string;
  groupName: string;
  closesAt: Date;
  state:
    | { kind: "open"; document: PrintDocument }
    | { kind: "replied"; reply: string }
    | { kind: "closed" }
    | { kind: "sent-by-reader" }
    | { kind: "for-someone-else"; addressedToName: string }
    | { kind: "not-at-a-destination" };
};

/**
 * What the reply page shows this person. Only someone who may reply sees the slip itself.
 * Null when there is no such message, or it takes no replies.
 */
export async function readReplySlip(actor: { userId: string }, messageId: string): Promise<ReplySlip | null> {
  const addressedTo = alias(householdUser, "addressed_to");
  const [found] = await database()
    .select({
      senderUserId: message.senderUserId,
      senderName: householdUser.name,
      groupName: printerGroup.name,
      audience: message.audience,
      addressedToUserId: message.addressedToUserId,
      addressedToName: addressedTo.name,
      closesAt: message.replyDeadline,
      open: replyWindowOpen,
    })
    .from(message)
    .innerJoin(householdUser, eq(householdUser.id, message.senderUserId))
    .innerJoin(printerGroup, eq(printerGroup.id, message.groupId))
    .leftJoin(addressedTo, eq(addressedTo.id, message.addressedToUserId))
    .where(and(eq(message.id, messageId), isNotNull(message.replyDeadline)));
  if (!found?.closesAt) return null;
  const slip = { senderName: found.senderName, groupName: found.groupName, closesAt: found.closesAt };
  if (found.senderUserId === actor.userId) return { ...slip, state: { kind: "sent-by-reader" } };
  if (found.audience === "person" && found.addressedToUserId !== actor.userId) {
    if (!found.addressedToName) throw new Error(`Message ${messageId} is for one person but names nobody.`);
    return { ...slip, state: { kind: "for-someone-else", addressedToName: found.addressedToName } };
  }
  const [copy] = await database()
    .select({ document: printJob.document })
    .from(printJob)
    .innerJoin(printerMember, and(eq(printerMember.periodId, printJob.ownershipPeriodId), eq(printerMember.userId, actor.userId)))
    .innerJoin(printerOwnership, and(eq(printerOwnership.id, printJob.ownershipPeriodId), isNull(printerOwnership.closedAt)))
    .where(eq(printJob.messageId, messageId))
    .limit(1);
  if (!copy) return { ...slip, state: { kind: "not-at-a-destination" } };
  if (!copy.document) throw new Error(`A copy of message ${messageId} has no document.`);
  const [reply] = await database()
    .select({ body: messageReply.body })
    .from(messageReply)
    .where(and(eq(messageReply.messageId, messageId), eq(messageReply.authorUserId, actor.userId)));
  if (reply) return { ...slip, state: { kind: "replied", reply: reply.body } };
  if (!found.open) return { ...slip, state: { kind: "closed" } };
  return { ...slip, state: { kind: "open", document: copy.document } };
}

export type ReplyResult = { outcome: "sent" } | { outcome: "refused"; reason: string };

const refused = (reason: string) => ({ outcome: "refused", reason }) as const;

/** Saves a person's one reply. `replySecret` comes from the code on the slip. */
export async function replyToMessage(
  actor: { userId: string },
  messageId: string,
  replySecret: string,
  body: string,
): Promise<ReplyResult> {
  const words = body.trim();
  if (!words || words.length > maximumReplyCharacters) return refused(`Write 1 to ${maximumReplyCharacters} characters.`);
  return database().transaction(async (transaction) => {
    // Holding the message row means the window cannot close while this reply commits.
    const [found] = await transaction
      .select({
        senderUserId: message.senderUserId,
        audience: message.audience,
        addressedToUserId: message.addressedToUserId,
        open: replyWindowOpen,
        atADestination: sql<boolean>`${atADestinationPrinter(actor.userId, messageId)}`,
      })
      .from(message)
      .where(and(eq(message.id, messageId), eq(message.replySecretHash, secretHash(replySecret))))
      .for("share");
    if (!found) return refused("Scan the complete code on the slip to reply.");
    if (found.senderUserId === actor.userId) return refused("You sent this slip.");
    if (found.audience === "person" && found.addressedToUserId !== actor.userId)
      return refused("This message is for someone else. Only they can reply.");
    if (!found.atADestination) return refused("This slip went to printers you are not part of.");
    if (!found.open) return refused("Replies to this slip have closed.");
    const saved = await transaction
      .insert(messageReply)
      .values({ messageId, authorUserId: actor.userId, body: words })
      .onConflictDoNothing()
      .returning({ messageId: messageReply.messageId });
    return saved.length ? { outcome: "sent" } : refused("You've already replied to this print.");
  });
}

type Reply = { authorName: string; body: string };

function readReplies(executor: DatabaseTransaction | ReturnType<typeof database>, messageId: string): Promise<Reply[]> {
  return executor
    .select({ authorName: householdUser.name, body: messageReply.body })
    .from(messageReply)
    .innerJoin(householdUser, eq(householdUser.id, messageReply.authorUserId))
    .where(eq(messageReply.messageId, messageId))
    .orderBy(asc(messageReply.createdAt), asc(householdUser.name));
}

const excerpt = (text: string) => (text.length > 280 ? text.slice(0, 279) + "…" : text);

const printedCharacters = (elements: PrintElement[]) =>
  elements.reduce(
    (count, element) => count + ("text" in element ? element.text.length : "label" in element ? element.label.length : 0),
    0,
  );

/**
 * The original and each reply with its author's name. As many replies as fit on one slip print,
 * then a line counting the rest, which the digest page shows.
 */
function digestDocument(groupName: string, caption: string, original: string, replies: Reply[], closing: PrintElement[]): PrintDocument {
  const opening: PrintElement[] = [
    { type: "heading", text: `Replies from ${groupName}` },
    { type: "caption", text: caption },
    { type: "divider" },
    { type: "text", text: excerpt(original) },
    { type: "divider" },
  ];
  const more = (count: number): PrintElement => ({ type: "caption", text: `And ${count} more.` });
  let characters = printedCharacters([...opening, ...closing, more(replies.length)]);
  const lines: PrintElement[] = [];
  for (const reply of replies) {
    const line = `${reply.authorName} · ${reply.body}`;
    const elementCount = opening.length + lines.length + 1 + closing.length + 1;
    if (characters + line.length > printDocumentLimits.maximumCharactersPerDocument) break;
    if (elementCount > printDocumentLimits.maximumElementCount) break;
    characters += line.length;
    lines.push({ type: "text", text: line });
  }
  const omitted = replies.length - lines.length;
  return {
    version: 1,
    theme: "message",
    elements: [...opening, ...lines, ...(omitted ? [more(omitted)] : []), ...closing],
  };
}

/**
 * Closes each reply window that has passed for messages whose digest prints on this board, and
 * queues the digests. The mailbox calls this after each poll.
 */
export async function queueDueReplyDigests(deviceId: string) {
  const due = await database()
    .select({ id: message.id })
    .from(message)
    .innerJoin(printerOwnership, eq(printerOwnership.id, message.digestOwnershipPeriodId))
    .where(
      and(
        eq(printerOwnership.deviceId, deviceId),
        isNull(printerOwnership.closedAt),
        isNull(message.repliesClosedAt),
        lte(message.replyDeadline, sql`now()`),
      ),
    );
  for (const { id } of due) await closeReplyWindow(id);
}

async function closeReplyWindow(messageId: string) {
  await database().transaction(async (transaction) => {
    // Waits for replies still committing, then closes the window exactly once.
    const [closed] = await transaction
      .update(message)
      .set({ repliesClosedAt: sql`now()` })
      .where(and(eq(message.id, messageId), isNull(message.repliesClosedAt), lte(message.replyDeadline, sql`now()`)))
      .returning({
        groupId: message.groupId,
        senderUserId: message.senderUserId,
        body: message.body,
        digestOwnershipPeriodId: message.digestOwnershipPeriodId,
      });
    if (!closed) return;
    if (!closed.digestOwnershipPeriodId) throw new Error(`Message ${messageId} has a reply window but no digest printer.`);
    const replies = await readReplies(transaction, messageId);
    if (!replies.length) return;
    // The digest carries the group's replies, so it prints only while the sender is still at
    // that printer and the printer is still in the group.
    const [destination] = await transaction
      .select({ groupName: printerGroup.name })
      .from(groupPrinter)
      .innerJoin(printerGroup, eq(printerGroup.id, groupPrinter.groupId))
      .innerJoin(printerOwnership, and(eq(printerOwnership.id, groupPrinter.ownershipPeriodId), isNull(printerOwnership.closedAt)))
      .innerJoin(printerMember, and(eq(printerMember.periodId, groupPrinter.ownershipPeriodId), eq(printerMember.userId, closed.senderUserId)))
      .where(and(eq(groupPrinter.groupId, closed.groupId), eq(groupPrinter.ownershipPeriodId, closed.digestOwnershipPeriodId)));
    if (!destination) return;
    const digestSecret = randomSecret();
    const count = `${replies.length} ${replies.length === 1 ? "reply" : "replies"} to your slip`;
    const slip = await renderSlip(
      digestDocument(destination.groupName, count, closed.body, replies, [
        { type: "qr", href: `${serviceOrigin()}/digest/${messageId}#${digestSecret}`, label: "Open digest" },
      ]),
    );
    await transaction.update(message).set({ digestSecretHash: secretHash(digestSecret) }).where(eq(message.id, messageId));
    await queueSlips(transaction, [
      { slip, ownershipPeriodId: closed.digestOwnershipPeriodId, submittedByUserId: closed.senderUserId, keptInHistory: true },
    ]);
  });
}

export type ReplyDigest =
  | { kind: "elsewhere" }
  | {
      kind: "readable";
      groupName: string;
      senderName: string;
      original: string;
      replies: Reply[];
      readerIsSender: boolean;
      shared: boolean;
    };

/**
 * The digest page. Its readers are the people at the printer it printed on, where the paper is.
 * Null when no digest printed for this message.
 */
export async function readReplyDigest(actor: { userId: string }, messageId: string): Promise<ReplyDigest | null> {
  const sharedCopy = alias(message, "shared_copy");
  const [found] = await database()
    .select({
      groupName: printerGroup.name,
      senderUserId: message.senderUserId,
      senderName: householdUser.name,
      original: message.body,
      atDigestPrinter: sql<boolean>`${exists(
        database()
          .select({ found: sql`1` })
          .from(printerMember)
          .innerJoin(printerOwnership, and(eq(printerOwnership.id, printerMember.periodId), isNull(printerOwnership.closedAt)))
          .where(and(eq(printerMember.periodId, message.digestOwnershipPeriodId), eq(printerMember.userId, actor.userId))),
      )}`,
      shared: sql<boolean>`${exists(
        database().select({ found: sql`1` }).from(sharedCopy).where(eq(sharedCopy.sharesDigestOfMessageId, message.id)),
      )}`,
    })
    .from(message)
    .innerJoin(householdUser, eq(householdUser.id, message.senderUserId))
    .innerJoin(printerGroup, eq(printerGroup.id, message.groupId))
    .where(and(eq(message.id, messageId), isNotNull(message.digestSecretHash)));
  if (!found) return null;
  if (!found.atDigestPrinter) return { kind: "elsewhere" };
  return {
    kind: "readable",
    groupName: found.groupName,
    senderName: found.senderName,
    original: found.original,
    replies: await readReplies(database(), messageId),
    readerIsSender: found.senderUserId === actor.userId,
    shared: found.shared,
  };
}

export type ShareDigestResult = { outcome: "shared" } | { outcome: "refused"; reason: string };

/**
 * Prints a digest once at every printer in the group, as a new message from its sender.
 * `shareMessageId` comes from the sender's browser, and a digest is shared at most once.
 */
export async function shareReplyDigest(
  actor: { userId: string; name: string },
  messageId: string,
  digestSecret: string,
  shareMessageId: string,
): Promise<ShareDigestResult> {
  const [found] = await database()
    .select({ groupId: message.groupId, senderUserId: message.senderUserId, body: message.body })
    .from(message)
    .where(and(eq(message.id, messageId), eq(message.digestSecretHash, secretHash(digestSecret))));
  if (!found) return refused("Scan the complete code on the digest to share it.");
  if (found.senderUserId !== actor.userId) return refused("Only the person who sent the slip can share its replies.");
  const group = await readGroup(actor, found.groupId);
  if (!group) return refused("You are no longer in this group.");
  const replies = await readReplies(database(), messageId);
  const slip = await renderSlip(digestDocument(group.name, `Shared by ${actor.name}`, found.body, replies, []));
  await database().transaction(async (transaction) => {
    const saved = await transaction
      .insert(message)
      .values({
        id: shareMessageId,
        groupId: found.groupId,
        senderUserId: actor.userId,
        audience: "everyone",
        body: `Replies to: ${excerpt(found.body)}`,
        sharesDigestOfMessageId: messageId,
      })
      .onConflictDoNothing()
      .returning({ id: message.id });
    if (!saved.length) return;
    await queueSlips(
      transaction,
      group.printers.map((printer) => ({
        slip,
        ownershipPeriodId: printer.id,
        submittedByUserId: actor.userId,
        keptInHistory: true,
        messageId: shareMessageId,
      })),
    );
  });
  return { outcome: "shared" };
}
