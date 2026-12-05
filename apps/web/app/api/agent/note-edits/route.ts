import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { noteBodySchema, noteTitleSchema } from "@receipty/shared/note-schemas";
import { updateNote } from "@/lib/household/notes";
import { noStore, problem } from "@/lib/print/http";

const editRequestSchema = actingMemberSchema.extend({
  noteId: z.uuid(),
  title: noteTitleSchema,
  body: noteBodySchema,
});

export async function POST(request: Request) {
  return withAgentMember(request, editRequestSchema, async (edit, person) => {
    const updated = await updateNote(person, edit.noteId, { title: edit.title, body: edit.body });
    if (updated === false)
      return problem(404, "Not Found", {
        detail: "This note is private, the person no longer belongs to its printer, or it is gone.",
      });
    if ("reason" in updated) return problem(422, "Unprocessable Content", { detail: updated.reason });
    return Response.json({ noteId: edit.noteId, updatedAt: updated.updatedAt.toISOString() }, { headers: noStore });
  });
}
