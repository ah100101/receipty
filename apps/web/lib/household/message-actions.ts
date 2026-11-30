"use server";
import { fullModeEnabled, prototypeEnabled } from "@/lib/environment";
import { sendMessage, type MessageAudience, type SendMessageResult } from "./messages";
import { householdSession } from "./session";
import { uuidPattern } from "./store";

const isUuid = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);

function validAudience(audience: MessageAudience): boolean {
  if (audience?.kind === "everyone") return true;
  if (audience?.kind === "printers")
    return Array.isArray(audience.printerIds) && audience.printerIds.length <= 100 && audience.printerIds.every(isUuid);
  return audience?.kind === "person" && typeof audience.userId === "string" && audience.userId.length <= 200;
}

/** Sends the signed-in person's message to a group, some of its printers or one person in it. */
export async function sendMessageAction(
  groupId: string,
  messageId: string,
  body: string,
  audience: MessageAudience,
): Promise<SendMessageResult> {
  const invalid: SendMessageResult = { outcome: "refused", reason: "This message could not be sent." };
  if (prototypeEnabled() || !fullModeEnabled()) return invalid;
  if (!isUuid(groupId) || !isUuid(messageId) || typeof body !== "string" || !validAudience(audience)) return invalid;
  const session = await householdSession();
  if (!session) return { outcome: "refused", reason: "Sign in again to send." };
  return sendMessage({ userId: session.user.id, name: session.user.name }, groupId, messageId, body, audience);
}
