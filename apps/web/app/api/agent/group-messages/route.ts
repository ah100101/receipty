import { createHash } from "node:crypto";
import { z } from "zod";
import { actingMemberSchema, actingPerson, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { messageAudienceSchema } from "@/lib/household/message-audience";
import { maximumMessageCharacters } from "@/lib/household/message-limits";
import { sendMessage } from "@/lib/household/messages";
import { noStore, problem, renderProblem } from "@/lib/print/http";

const groupMessageRequestSchema = actingMemberSchema.extend({
  groupId: z.uuid(),
  text: z.string().min(1).max(maximumMessageCharacters),
  audience: messageAudienceSchema,
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,255}$/),
});

/** The message's ID for one tool call, so a call that runs twice sends one message. Shaped as a version 8 UUID. */
function messageIdFor(userId: string, idempotencyKey: string) {
  const hex = createHash("sha256").update(`${userId}\n${idempotencyKey}`).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** Sends a message the person approved in their chat with Eve, as that person. */
export async function POST(request: Request) {
  const messageRequest = await readAgentServiceRequest(request, groupMessageRequestSchema);
  if (messageRequest instanceof Response) return messageRequest;
  const person = await actingPerson(messageRequest);
  if (!person) return notAMember();
  const { groupId, text, audience, idempotencyKey } = messageRequest;
  try {
    const result = await sendMessage(person, groupId, messageIdFor(person.userId, idempotencyKey), text, audience, null);
    if (result.outcome === "refused") return problem(422, "Unprocessable Content", { detail: result.reason });
    return Response.json({ groupId, sent: true }, { headers: noStore });
  } catch (error) {
    return renderProblem(error);
  }
}
