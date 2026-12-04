import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { setTodoTaskCompleted } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const completionRequestSchema = actingMemberSchema.extend({ taskId: z.uuid(), completed: z.boolean() });

/** Checks a task off, or opens it again. */
export async function POST(request: Request) {
  return withAgentMember(request, completionRequestSchema, async (completion, person) => {
    if (!(await setTodoTaskCompleted(person, completion.taskId, completion.completed)))
      return problem(404, "Not Found", { detail: "This task is on a list the person cannot change, or it is gone." });
    return Response.json({ taskId: completion.taskId, completed: completion.completed }, { headers: noStore });
  });
}
