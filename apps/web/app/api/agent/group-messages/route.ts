import { createHash } from "node:crypto";
import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { messageAudienceSchema, replyWindowHoursChoiceSchema } from "@receipty/shared/message-audience";
import { defaultReplyWindowHours } from "@receipty/shared/message-limits";
import { idempotencyKeySchema, printDocumentSchema } from "@receipty/shared/print-document";
import { sendMessage } from "@/lib/household/messages";
import { noStore, problem } from "@/lib/http";

const groupMessageRequestSchema = actingMemberSchema.extend({
  groupId: z.uuid(),
  document: printDocumentSchema,
  audience: messageAudienceSchema,
  replyWindowHours: replyWindowHoursChoiceSchema.default(defaultReplyWindowHours),
  senderTimeZone: z.string().min(1).max(100).optional(),
  idempotencyKey: idempotencyKeySchema,
});

/** The message's ID for one tool call, so a call that runs twice sends one message. Shaped as a version 8 UUID. */
function messageIdFor(userId: string, idempotencyKey: string) {
  const hex = createHash("sha256").update(`${userId}\n${idempotencyKey}`).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Sends a rich receipt the person approved in their chat with Eve, as that person. */
export async function POST(request: Request) {
  return withAgentMember(
    request,
    groupMessageRequestSchema,
    async ({ groupId, document, audience, replyWindowHours, senderTimeZone, idempotencyKey }, person) => {
      const messageId = messageIdFor(person.userId, idempotencyKey);
      const replyWindow = replyWindowHours !== 0 ? { hours: replyWindowHours, senderTimeZone } : null;
      const result = await sendMessage(person, groupId, messageId, { kind: "document", document }, audience, replyWindow);
      if (result.outcome === "refused") return problem(422, "Unprocessable Content", { detail: result.reason });
      return Response.json({ groupId, sent: true, messageId }, { headers: noStore });
    },
  );
}
