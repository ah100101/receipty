"use server";
import { refresh } from "next/cache";
import { messageAudienceSchema, type MessageAudience } from "@receipty/shared/message-audience";
import { replyWindowHours } from "@receipty/shared/message-limits";
import { sendMessage, type SendMessageResult } from "./messages";
import { validTimeZone } from "@receipty/shared/printer-identity";
import { replyToMessage, shareReplyDigest, type ReplyResult, type ShareDigestResult } from "./replies";
import { isPhotoChoice, type PhotoChoice } from "@/lib/media/media";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";
import { fullModeMember } from "./session";
import { isUuid } from "@/lib/uuid";

const unavailable = { outcome: "refused", reason: "This could not be done." } as const;

function validReplyWindow(replyWindow: { hours: number; timeZone: string } | null): boolean {
  if (replyWindow === null) return true;
  return (
    replyWindowHours.some((hours) => hours === replyWindow?.hours) &&
    typeof replyWindow.timeZone === "string" &&
    validTimeZone(replyWindow.timeZone)
  );
}

/** Sends the signed-in person's message to a group, some of its printers or one person in it. A sent message refreshes the page. */
export async function sendMessageAction(
  groupId: string,
  messageId: string,
  body: string,
  audience: MessageAudience,
  replyWindow: { hours: (typeof replyWindowHours)[number]; timeZone: string } | null,
  photo: PhotoChoice | null,
): Promise<SendMessageResult> {
  if (!isUuid(groupId) || !isUuid(messageId) || typeof body !== "string" || !messageAudienceSchema.safeParse(audience).success) return unavailable;
  if (photo !== null && !isPhotoChoice(photo)) return unavailable;
  if (!validReplyWindow(replyWindow)) return unavailable;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to send." };
  const result = await sendMessage(
    member,
    groupId,
    messageId,
    { kind: "composer", body, photo },
    audience,
    replyWindow && { hours: replyWindow.hours, senderTimeZone: replyWindow.timeZone },
  );
  if (result.outcome === "sent") refresh();
  return result;
}

/** Saves the signed-in person's reply, then refreshes the page. `replySecret` is the secret from the slip's code. */
export async function replyToMessageAction(messageId: string, replySecret: string, body: string): Promise<ReplyResult> {
  if (!isUuid(messageId) || !hasRandomSecretShape(replySecret) || typeof body !== "string") return unavailable;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to reply." };
  const result = await replyToMessage(member, messageId, replySecret, body);
  if (result.outcome === "sent" || result.terminal) refresh();
  return result;
}

/** Shares a reply digest with the whole group, then refreshes the page. `digestSecret` is the secret from the digest's code. */
export async function shareReplyDigestAction(
  messageId: string,
  digestSecret: string,
  shareMessageId: string,
): Promise<ShareDigestResult> {
  if (!isUuid(messageId) || !hasRandomSecretShape(digestSecret) || !isUuid(shareMessageId)) return unavailable;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to share." };
  const result = await shareReplyDigest(member, messageId, digestSecret, shareMessageId);
  if (result.outcome === "shared") refresh();
  return result;
}
