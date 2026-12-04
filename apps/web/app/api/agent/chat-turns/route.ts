import { z } from "zod";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { saveChatTurn } from "@/lib/agent/chats";

const chatTurnSchema = actingMemberSchema.extend({
  eveSessionId: z.string().min(1).max(200),
  eveTurnId: z.string().min(1).max(200),
  title: z.string().min(1).max(200).optional(),
  personText: z.string().min(1),
  replyMarkdown: z.string(),
  printJobIds: z.array(z.uuid()),
});

/** Saves one finished turn of a person's chat, for their chat history. */
export async function POST(request: Request) {
  const chatTurn = await readAgentServiceRequest(request, chatTurnSchema);
  if (chatTurn instanceof Response) return chatTurn;
  if (!(await saveChatTurn(chatTurn))) return notAMember();
  return new Response(null, { status: 204 });
}
