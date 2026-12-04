import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { serviceOrigin } from "@/lib/environment";
import { readAllTodoLists } from "@/lib/household/todos";
import { noStore } from "@/lib/print/http";

/** Every list the person may open, with its tasks and the address that opens it live. */
export async function POST(request: Request) {
  return withAgentMember(request, actingMemberSchema, async (_member, person) => {
    const lists = (await readAllTodoLists(person)).map((list) => ({
      id: list.id,
      name: list.name,
      sharedWithPrinter: list.printer?.name ?? null,
      liveListUrl: `${serviceOrigin()}/todo/${list.id}`,
      tasks: list.tasks.map(({ id, text, tag, completed }) => ({ id, text, tag, completed })),
    }));
    return Response.json({ lists }, { headers: noStore });
  });
}
