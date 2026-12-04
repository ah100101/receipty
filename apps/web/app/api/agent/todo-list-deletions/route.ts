import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { deleteTodoList } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const deletionRequestSchema = actingMemberSchema.extend({ listId: z.uuid() });

/** Deletes a list and its tasks, for everyone who could open it. */
export async function POST(request: Request) {
  return withAgentMember(request, deletionRequestSchema, async (deletion, person) => {
    if (!(await deleteTodoList(person, deletion.listId)))
      return problem(404, "Not Found", { detail: "This list is private, the person no longer belongs to its printer, or it is gone." });
    return Response.json({ listId: deletion.listId, deleted: true }, { headers: noStore });
  });
}
