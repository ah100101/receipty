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
import type { PrintDocument, PrintElement } from "@receipty/shared/print-document";
import { truncateToCodeUnits } from "@/lib/print/emoji";
import { slipFontPrints, unprintableTextRefusal } from "@/lib/print/render";
import { queueSlips, renderLongestSlip } from "@/lib/print/submit";
import { randomSecret, secretHash } from "@/lib/secrets";
import { readGroup } from "./groups";
import { maximumReplyCharacters } from "@receipty/shared/message-limits";
import { timeZoneLabel } from "@receipty/shared/printer-identity";
import { notifySlipRecipients } from "./push-notifications";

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

function isPaperReplyQr(element: PrintElement): boolean {
  if (element.type !== "qr" || !URL.canParse(element.href)) return false;
  const parsed = new URL(element.href);
  return parsed.origin === serviceOrigin() && parsed.pathname.startsWith("/reply/");
}

function stripReplyQrElements<T extends PrintElement>(elements: readonly T[]): T[] {
  const cleaned: T[] = [];
  for (const element of elements) {
    if (isPaperReplyQr(element)) continue;
    if (element.type === "row" || element.type === "stack") {
      cleaned.push({ ...element, children: stripReplyQrElements(element.children) } as T);
    } else {
      cleaned.push(element);
    }
  }
  return cleaned;
}

/** Removes paper-only reply-proof QR codes before rendering a slip on screen, keeping the printed paper copy intact. */
export function stripPaperReplyQr(document: PrintDocument): PrintDocument {
  return { ...document, elements: stripReplyQrElements(document.elements) };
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
    | { kind: "open"; document: PrintDocument; slipJobId: string }
    | { kind: "replied"; reply: string; document: PrintDocument; slipJobId: string }
    | { kind: "closed"; document: PrintDocument; slipJobId: string }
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
  const [[copy], [reply]] = await Promise.all([
    database()
      .select({ id: printJob.id, document: printJob.document })
      .from(printJob)
      .innerJoin(printerMember, and(eq(printerMember.periodId, printJob.ownershipPeriodId), eq(printerMember.userId, actor.userId)))
      .innerJoin(printerOwnership, and(eq(printerOwnership.id, printJob.ownershipPeriodId), isNull(printerOwnership.closedAt)))
      .where(eq(printJob.messageId, messageId))
      .limit(1),
    database()
      .select({ body: messageReply.body })
      .from(messageReply)
      .where(and(eq(messageReply.messageId, messageId), eq(messageReply.authorUserId, actor.userId))),
  ]);
  if (!copy) return { ...slip, state: { kind: "not-at-a-destination" } };
  if (!copy.document) throw new Error(`A copy of message ${messageId} has no document.`);
  const screenDocument = stripPaperReplyQr(copy.document);
  if (reply) return { ...slip, state: { kind: "replied", reply: reply.body, document: screenDocument, slipJobId: copy.id } };
  if (!found.open) return { ...slip, state: { kind: "closed", document: screenDocument, slipJobId: copy.id } };
  return { ...slip, state: { kind: "open", document: screenDocument, slipJobId: copy.id } };
}

export type ReplyResult = { outcome: "sent" } | { outcome: "refused"; reason: string; terminal?: boolean };

const refused = (reason: string, terminal = false) =>
  terminal ? ({ outcome: "refused", reason, terminal: true } as const) : ({ outcome: "refused", reason } as const);

/** Saves a person's one reply. `replySecret` comes from the code on the slip. */
export async function replyToMessage(
  actor: { userId: string },
  messageId: string,
  replySecret: string,
  body: string,
): Promise<ReplyResult> {
  const words = body.trim();
  if (!words || words.length > maximumReplyCharacters) return refused(`Write 1 to ${maximumReplyCharacters} characters.`);
  // The reply prints later in the sender's digest, so words the printer cannot print are refused now.
  const unprintable = await unprintableTextRefusal(words, "this reply");
  if (unprintable) return refused(unprintable.reason);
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
    if (!found) return refused("Scan the complete code on the receipt to reply.");
    if (found.senderUserId === actor.userId) return refused("You sent this receipt.", true);
    if (found.audience === "person" && found.addressedToUserId !== actor.userId)
      return refused("This message is for someone else. Only they can reply.", true);
    if (!found.atADestination) return refused("This receipt went to printers you are not part of.", true);
    if (!found.open) return refused("Replies to this receipt have closed.", true);
    const saved = await transaction
      .insert(messageReply)
      .values({ messageId, authorUserId: actor.userId, body: words })
      .onConflictDoNothing()
      .returning({ messageId: messageReply.messageId });
    return saved.length ? { outcome: "sent" } : refused("You've already replied to this print.", true);
  });
}

type Reply = { authorName: string; body: string };

const replyCount = (count: number) => `${count} ${count === 1 ? "reply" : "replies"}`;

function readReplies(executor: DatabaseTransaction | ReturnType<typeof database>, messageId: string): Promise<Reply[]> {
  return executor
    .select({ authorName: householdUser.name, body: messageReply.body })
    .from(messageReply)
    .innerJoin(householdUser, eq(householdUser.id, messageReply.authorUserId))
    .where(eq(messageReply.messageId, messageId))
    .orderBy(asc(messageReply.createdAt), asc(householdUser.name));
}

const excerpt = (text: string) => truncateToCodeUnits(text, 280);

const replyLine = (reply: Reply) => `${reply.authorName} · ${reply.body}`;

/**
 * Each reply as it prints. A reply or name saved before they were checked may hold characters the slip
 * fonts lack. That reply prints as a line saying so, and the digest page shows it.
 */
function printableReplyLines(replies: Reply[]): Promise<string[]> {
  return Promise.all(
    replies.map(async (reply) =>
      (await slipFontPrints(replyLine(reply))) ? replyLine(reply) : "One reply has characters the printer can’t print.",
    ),
  );
}

/** The group's name as it prints. A name saved before names were checked may not print. */
const printableGroupName = async (groupName: string) => ((await slipFontPrints(groupName)) ? groupName : "your group");

/** The original message excerpt as it prints, falling back safely if it holds unprintable characters. */
async function printableOriginalExcerpt(original: string): Promise<string> {
  if (!original.trim()) return "Photo";
  const shortened = excerpt(original);
  return (await slipFontPrints(shortened)) ? shortened : "Original receipt";
}

/**
 * The original and the first `printedCount` reply lines, each with its author's name, then a line
 * counting the rest, which the digest page shows.
 */
function digestDocument(
  groupName: string,
  caption: string,
  original: string,
  replyLines: string[],
  printedCount: number,
  closing: PrintElement[],
): PrintDocument {
  const omitted = replyLines.length - printedCount;
  const originalExcerpt = original.trim() ? excerpt(original) : "Photo";
  return {
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: `Replies from ${groupName}` },
      { type: "caption", text: caption },
      { type: "divider" },
      { type: "text", text: originalExcerpt },
      { type: "divider" },
      ...replyLines.slice(0, printedCount).map((text): PrintElement => ({ type: "text", text })),
      ...(omitted ? [{ type: "caption", text: `And ${omitted} more.` } as const] : []),
      ...closing,
    ],
  };
}

/**
 * Closes each reply window that has passed for messages whose digest prints on this board, and
 * queues the digests (including crash-recovery for closed windows whose digest was not yet queued).
 * The mailbox calls this after each poll.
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
        isNull(message.digestSettledAt),
        isNotNull(message.replyDeadline),
        lte(message.replyDeadline, sql`now()`),
      ),
    );
  for (const { id } of due) await closeReplyWindow(id);
}

async function closeReplyWindow(messageId: string) {
  // Step 1 (short tx): wait for committing replies and close the window once, or load an already-closed
  // window whose digest was interrupted before committing.
  const closed = await database().transaction(async (transaction) => {
    const [newlyClosed] = await transaction
      .update(message)
      .set({ repliesClosedAt: sql`now()` })
      .where(and(eq(message.id, messageId), isNull(message.repliesClosedAt), lte(message.replyDeadline, sql`now()`)))
      .returning({
        groupId: message.groupId,
        senderUserId: message.senderUserId,
        body: message.body,
        digestOwnershipPeriodId: message.digestOwnershipPeriodId,
      });
    if (newlyClosed) return newlyClosed;
    const [pendingDigest] = await transaction
      .select({
        groupId: message.groupId,
        senderUserId: message.senderUserId,
        body: message.body,
        digestOwnershipPeriodId: message.digestOwnershipPeriodId,
      })
      .from(message)
      .where(and(eq(message.id, messageId), isNotNull(message.repliesClosedAt), isNull(message.digestSettledAt)));
    return pendingDigest ?? null;
  });
  if (!closed) return;
  if (!closed.digestOwnershipPeriodId) throw new Error(`Message ${messageId} has a reply window but no digest printer.`);

  // Step 2 (outside DB tx): read replies, verify destination, and render the digest slip.
  const [replies, [destination]] = await Promise.all([
    readReplies(database(), messageId),
    database()
      .select({ groupName: printerGroup.name })
      .from(groupPrinter)
      .innerJoin(printerGroup, eq(printerGroup.id, groupPrinter.groupId))
      .innerJoin(printerOwnership, and(eq(printerOwnership.id, groupPrinter.ownershipPeriodId), isNull(printerOwnership.closedAt)))
      .innerJoin(printerMember, and(eq(printerMember.periodId, groupPrinter.ownershipPeriodId), eq(printerMember.userId, closed.senderUserId)))
      .where(and(eq(groupPrinter.groupId, closed.groupId), eq(groupPrinter.ownershipPeriodId, closed.digestOwnershipPeriodId))),
  ]);
  if (!replies.length || !destination) {
    await database()
      .update(message)
      .set({ digestSettledAt: sql`now()` })
      .where(and(eq(message.id, messageId), isNull(message.digestSettledAt)));
    return;
  }
  const digestSecret = randomSecret();
  const count = `${replyCount(replies.length)} to your receipt`;
  const code: PrintElement = { type: "qr", href: `${serviceOrigin()}/digest/${messageId}#${digestSecret}`, label: "Open digest" };
  // This runs after every poll, so nothing here may fail on words saved before they were checked.
  const [groupName, replyLines, originalExcerpt] = await Promise.all([
    printableGroupName(destination.groupName),
    printableReplyLines(replies),
    printableOriginalExcerpt(closed.body),
  ]);
  const slip = await renderLongestSlip(replyLines.length, (printedCount) =>
    digestDocument(groupName, count, originalExcerpt, replyLines, printedCount, [code]),
  );

  // Step 3 (short tx): settle the digest slot once and queue the rendered slip atomically.
  await database().transaction(async (transaction) => {
    const [claimed] = await transaction
      .update(message)
      .set({ digestSecretHash: secretHash(digestSecret), digestSettledAt: sql`now()` })
      .where(and(eq(message.id, messageId), isNull(message.digestSettledAt)))
      .returning({ id: message.id });
    if (!claimed) return;
    await queueSlips(transaction, [
      { slip, ownershipPeriodId: closed.digestOwnershipPeriodId!, submittedByUserId: closed.senderUserId, keptInHistory: true },
    ]);
  });
}

export type ReplyDigest =
  | { kind: "elsewhere" }
  | {
      kind: "readable";
      groupName: string;
      senderName: string;
      /** The digest with every reply, as the page draws it. */
      document: PrintDocument;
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
  const replies = await readReplies(database(), messageId);
  const readerIsSender = found.senderUserId === actor.userId;
  const caption = `${replyCount(replies.length)} to ${readerIsSender ? "your" : `${found.senderName}’s`} receipt`;
  return {
    kind: "readable",
    groupName: found.groupName,
    senderName: found.senderName,
    document: digestDocument(found.groupName, caption, found.original, replies.map(replyLine), replies.length, []),
    readerIsSender,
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
  if (found.senderUserId !== actor.userId) return refused("Only the person who sent the receipt can share its replies.");
  const [group, replies] = await Promise.all([readGroup(actor, found.groupId), readReplies(database(), messageId)]);
  if (!group) return refused("You are no longer in this group.");
  if (!(await slipFontPrints(actor.name)))
    return refused("The printer can’t print some characters in your name. Change your name on the account page, then share again.");
  const [groupName, replyLines, originalExcerpt] = await Promise.all([
    printableGroupName(group.name),
    printableReplyLines(replies),
    printableOriginalExcerpt(found.body),
  ]);
  const slip = await renderLongestSlip(replyLines.length, (printedCount) =>
    digestDocument(groupName, `Shared by ${actor.name}`, originalExcerpt, replyLines, printedCount, []),
  );
  // Sharing twice finds the shared message already saved, and neither prints nor notifies again.
  let newlyShared = false;
  await database().transaction(async (transaction) => {
    const saved = await transaction
      .insert(message)
      .values({
        id: shareMessageId,
        groupId: found.groupId,
        senderUserId: actor.userId,
        audience: "everyone",
        body: found.body.trim() ? `Replies to: ${excerpt(found.body)}` : "Replies to a photo",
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
    newlyShared = true;
  });
  if (newlyShared)
    notifySlipRecipients({
      senderUserId: actor.userId,
      senderName: actor.name,
      groupId: found.groupId,
      printerIds: group.printers.map((printer) => printer.id),
      addressedToUserId: null,
      what: "the replies",
    });
  return { outcome: "shared" };
}
