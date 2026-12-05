import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { todoTaskTagSchema, todoTaskTextSchema } from "@receipty/shared/todo-schemas";
import { updateTodoTask } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const editRequestSchema = actingMemberSchema.extend({
  taskId: z.uuid(),
  text: todoTaskTextSchema,
  tag: todoTaskTagSchema,
});

/** Changes a task's words and tag. */
export async function POST(request: Request) {
  return withAgentMember(request, editRequestSchema, async (edit, person) => {
    const edited = await updateTodoTask(person, edit.taskId, { text: edit.text, tag: edit.tag });
    if (edited === false)
      return problem(404, "Not Found", { detail: "This task is on a list the person cannot change, or it is gone." });
    if (edited !== true) return problem(422, "Unprocessable Content", { detail: edited.reason });
    return Response.json({ taskId: edit.taskId }, { headers: noStore });
  });
}
