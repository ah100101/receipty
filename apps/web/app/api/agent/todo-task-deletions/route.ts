import { z } from "zod";
import { actingMemberSchema, actingPerson, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { deleteTodoTask } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const deletionRequestSchema = actingMemberSchema.extend({ taskId: z.uuid() });

/** Deletes one task. */
export async function POST(request: Request) {
  const deletion = await readAgentServiceRequest(request, deletionRequestSchema);
  if (deletion instanceof Response) return deletion;
  const person = await actingPerson(deletion);
  if (!person) return notAMember();
  if (!(await deleteTodoTask(person, deletion.taskId)))
    return problem(404, "Not Found", { detail: "This task is on a list the person cannot change, or it is gone." });
  return Response.json({ taskId: deletion.taskId, deleted: true }, { headers: noStore });
}
