import { actingMemberSchema, actingPerson, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { serviceOrigin } from "@/lib/environment";
import { listTodoLists, readTodoList } from "@/lib/household/todos";
import { noStore } from "@/lib/print/http";

/** Every list the person may open, with its tasks and the address that opens it live. */
export async function POST(request: Request) {
  const member = await readAgentServiceRequest(request, actingMemberSchema);
  if (member instanceof Response) return member;
  const person = await actingPerson(member);
  if (!person) return notAMember();
  const lists = [];
  for (const { id } of await listTodoLists(person)) {
    const list = await readTodoList(person, id);
    if (!list) continue;
    lists.push({
      id: list.id,
      name: list.name,
      sharedWithPrinter: list.printer?.name ?? null,
      liveListUrl: `${serviceOrigin()}/todo/${list.id}`,
      tasks: list.tasks.map(({ id, text, tag, completed }) => ({ id, text, tag, completed })),
    });
  }
  return Response.json({ lists }, { headers: noStore });
}
