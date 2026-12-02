import { z } from "zod";
import { actingMemberSchema, actingPerson, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { maximumTagCharacters, maximumTaskCharacters, tagPattern } from "@/lib/household/todo-limits";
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
  const addRequest = await readAgentServiceRequest(request, addTasksRequestSchema);
  if (addRequest instanceof Response) return addRequest;
  const person = await actingPerson(addRequest);
  if (!person) return notAMember();
  if (!(await addTodoTasks(person, addRequest.listId, addRequest.tasks)))
    return problem(404, "Not Found", { detail: "This list is private or the person no longer belongs to its printer." });
  return Response.json({ added: addRequest.tasks.length }, { status: 201, headers: noStore });
}
