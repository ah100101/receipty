import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { maximumListNameCharacters } from "@receipty/shared/todo-limits";
import { createTodoList } from "@/lib/household/todos";
import { noStore, problem } from "@/lib/print/http";

const creationRequestSchema = actingMemberSchema.extend({
  name: z.string().trim().min(1).max(maximumListNameCharacters),
  sharedWithThisPrinter: z.boolean(),
});

/** Starts a list: the person's own, or one shared with everyone at the printer they are chatting with. */
export async function POST(request: Request) {
  return withAgentMember(request, creationRequestSchema, async (creation, person) => {
    const created = await createTodoList(person, creation.name, creation.sharedWithThisPrinter ? creation.ownershipPeriodId : null);
    if ("reason" in created) return problem(422, "Unprocessable Content", { detail: created.reason });
    return Response.json(created, { status: 201, headers: noStore });
  });
}
