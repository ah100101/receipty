"use server";
import { replyWindowHours } from "./message-limits";
import { sendMessage, type MessageAudience, type SendMessageResult } from "./messages";
import { validTimeZone } from "./printer-identity";
import { replyToMessage, shareReplyDigest, type ReplyResult, type ShareDigestResult } from "./replies";
import { fullModeMember } from "./session";
import { isUuid } from "./store";

const isPaperSecret = (value: unknown): value is string => typeof value === "string" && /^[\w-]{43}$/.test(value);
const unavailable = { outcome: "refused", reason: "This could not be done." } as const;

function validAudience(audience: MessageAudience): boolean {
  if (audience?.kind === "everyone") return true;
  if (audience?.kind === "printers")
    return Array.isArray(audience.printerIds) && audience.printerIds.length <= 100 && audience.printerIds.every(isUuid);
  return audience?.kind === "person" && typeof audience.userId === "string" && audience.userId.length <= 200;
}

function validReplyWindow(replyWindow: { hours: number; timeZone: string } | null): boolean {
  if (replyWindow === null) return true;
  return (
    replyWindowHours.some((hours) => hours === replyWindow?.hours) &&
    typeof replyWindow.timeZone === "string" &&
    validTimeZone(replyWindow.timeZone)
  );
}

/** Sends the signed-in person's message to a group, some of its printers or one person in it. */
export async function sendMessageAction(
  groupId: string,
  messageId: string,
  body: string,
  audience: MessageAudience,
  replyWindow: { hours: (typeof replyWindowHours)[number]; timeZone: string } | null,
): Promise<SendMessageResult> {
  if (!isUuid(groupId) || !isUuid(messageId) || typeof body !== "string" || !validAudience(audience)) return unavailable;
  if (!validReplyWindow(replyWindow)) return unavailable;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to send." };
  return sendMessage(
    member,
    groupId,
    messageId,
    body,
    audience,
    replyWindow && { hours: replyWindow.hours, senderTimeZone: replyWindow.timeZone },
  );
}

/** Saves the signed-in person's reply. `replySecret` is the secret from the slip's code. */
export async function replyToMessageAction(messageId: string, replySecret: string, body: string): Promise<ReplyResult> {
  if (!isUuid(messageId) || !isPaperSecret(replySecret) || typeof body !== "string") return unavailable;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to reply." };
  return replyToMessage(member, messageId, replySecret, body);
}

/** Shares a reply digest with the whole group. `digestSecret` is the secret from the digest's code. */
export async function shareReplyDigestAction(
  messageId: string,
  digestSecret: string,
  shareMessageId: string,
): Promise<ShareDigestResult> {
  if (!isUuid(messageId) || !isPaperSecret(digestSecret) || !isUuid(shareMessageId)) return unavailable;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to share." };
  return shareReplyDigest(member, messageId, digestSecret, shareMessageId);
}
