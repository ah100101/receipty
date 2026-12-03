import { z } from "zod";
import { actingMemberSchema, actingPerson, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { maximumTagCharacters, maximumTaskCharacters, tagPattern } from "@/lib/household/todo-limits";
import { updateTodoTask } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const editRequestSchema = actingMemberSchema.extend({
  taskId: z.uuid(),
  text: z.string().trim().min(1).max(maximumTaskCharacters),
  tag: z.union([z.literal(""), z.string().max(maximumTagCharacters).regex(tagPattern)]),
});

/** Changes a task's words and tag. */
export async function POST(request: Request) {
  const edit = await readAgentServiceRequest(request, editRequestSchema);
  if (edit instanceof Response) return edit;
  const person = await actingPerson(edit);
  if (!person) return notAMember();
  const edited = await updateTodoTask(person, edit.taskId, { text: edit.text, tag: edit.tag });
  if (edited === false)
    return problem(404, "Not Found", { detail: "This task is on a list the person cannot change, or it is gone." });
  if (edited !== true) return problem(422, "Unprocessable Content", { detail: edited.reason });
  return Response.json({ taskId: edit.taskId }, { headers: noStore });
}
