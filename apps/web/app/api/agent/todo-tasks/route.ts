import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { maximumTagCharacters, maximumTaskCharacters, tagPattern } from "@receipty/shared/todo-limits";
import { addTodoTasks } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const addTasksRequestSchema = actingMemberSchema.extend({
  listId: z.uuid(),
  tasks: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(maximumTaskCharacters),
        tag: z.union([z.literal(""), z.string().max(maximumTagCharacters).regex(tagPattern)]),
      }),
    )
    .min(1)
    .max(50),
});

/** Adds tasks to a list the person may change. */
export async function POST(request: Request) {
  return withAgentMember(request, addTasksRequestSchema, async (addRequest, person) => {
    const added = await addTodoTasks(person, addRequest.listId, addRequest.tasks);
    if (added === false)
      return problem(404, "Not Found", { detail: "This list is private or the person no longer belongs to its printer." });
    if (added !== true) return problem(422, "Unprocessable Content", { detail: added.reason });
    return Response.json({ added: addRequest.tasks.length }, { status: 201, headers: noStore });
  });
}
