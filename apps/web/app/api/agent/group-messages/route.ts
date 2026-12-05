import { createHash } from "node:crypto";
import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { messageAudienceSchema } from "@receipty/shared/message-audience";
import { maximumMessageCharacters } from "@receipty/shared/message-limits";
import { idempotencyKeySchema } from "@receipty/shared/print-document";
import { sendMessage } from "@/lib/household/messages";
import { noStore, problem } from "@/lib/print/http";

const groupMessageRequestSchema = actingMemberSchema.extend({
  groupId: z.uuid(),
  text: z.string().min(1).max(maximumMessageCharacters),
  audience: messageAudienceSchema,
  idempotencyKey: idempotencyKeySchema,
});

/** The message's ID for one tool call, so a call that runs twice sends one message. Shaped as a version 8 UUID. */
function messageIdFor(userId: string, idempotencyKey: string) {
  const hex = createHash("sha256").update(`${userId}\n${idempotencyKey}`).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Sends a message the person approved in their chat with Eve, as that person. */
export async function POST(request: Request) {
  return withAgentMember(request, groupMessageRequestSchema, async ({ groupId, text, audience, idempotencyKey }, person) => {
    const result = await sendMessage(person, groupId, messageIdFor(person.userId, idempotencyKey), text, audience, null);
    if (result.outcome === "refused") return problem(422, "Unprocessable Content", { detail: result.reason });
    return Response.json({ groupId, sent: true }, { headers: noStore });
  });
}
