"use server";
import { refresh } from "next/cache";
import { messageAudienceSchema, type MessageAudience } from "@receipty/shared/message-audience";
import { sendMessage, type SendMessageResult } from "./messages";
import { isPhotoChoice, type PhotoChoice } from "@/lib/media/media";
import { fullModeMember } from "./session";
import { isUuid } from "@/lib/uuid";

const unavailable = { outcome: "refused", reason: "This could not be done." } as const;

/** Sends the signed-in person's message to a group, some of its printers or one person in it. A sent message refreshes the page. */
export async function sendMessageAction(
  groupId: string,
  messageId: string,
  body: string,
  audience: MessageAudience,
  photo: PhotoChoice | null,
): Promise<SendMessageResult> {
  if (!isUuid(groupId) || !isUuid(messageId) || typeof body !== "string" || !messageAudienceSchema.safeParse(audience).success) return unavailable;
  if (photo !== null && !isPhotoChoice(photo)) return unavailable;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to send." };
  const result = await sendMessage(member, groupId, messageId, { kind: "composer", body, photo }, audience);
  if (result.outcome === "sent") refresh();
  return result;
}
