import { z } from "zod";
import { actingMemberSchema, actingPerson, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { maximumListNameCharacters } from "@/lib/household/todo-limits";
import { renameTodoList } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const renameRequestSchema = actingMemberSchema.extend({
  listId: z.uuid(),
  name: z.string().trim().min(1).max(maximumListNameCharacters),
});

/** Renames a list the person may change. */
export async function POST(request: Request) {
  const rename = await readAgentServiceRequest(request, renameRequestSchema);
  if (rename instanceof Response) return rename;
  const person = await actingPerson(rename);
  if (!person) return notAMember();
  const renamed = await renameTodoList(person, rename.listId, rename.name);
  if (renamed === false)
    return problem(404, "Not Found", { detail: "This list is private or the person no longer belongs to its printer." });
  if (renamed !== true) return problem(422, "Unprocessable Content", { detail: renamed.reason });
  return Response.json({ listId: rename.listId, name: rename.name }, { headers: noStore });
}
