import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { noteBodySchema, noteTitleSchema } from "@receipty/shared/note-schemas";
import { createNote } from "@/lib/household/notes";
import { noStore, problem } from "@/lib/print/http";

const creationRequestSchema = actingMemberSchema.extend({
  title: noteTitleSchema,
  body: noteBodySchema.default(""),
  sharedWithThisPrinter: z.boolean(),
});

export async function POST(request: Request) {
  return withAgentMember(request, creationRequestSchema, async (creation, person) => {
    const created = await createNote(
      person,
      creation.title,
      creation.body,
      creation.sharedWithThisPrinter ? creation.ownershipPeriodId : null,
    );
    if ("reason" in created) return problem(422, "Unprocessable Content", { detail: created.reason });
    return Response.json(created, { status: 201, headers: noStore });
  });
}
