import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { deleteNote } from "@/lib/household/notes";
import { noStore, problem } from "@/lib/print/http";

const deletionRequestSchema = actingMemberSchema.extend({ noteId: z.uuid() });

export async function POST(request: Request) {
  return withAgentMember(request, deletionRequestSchema, async (deletion, person) => {
    if (!(await deleteNote(person, deletion.noteId)))
      return problem(404, "Not Found", {
        detail: "This note is private, the person no longer belongs to its printer, or it is gone.",
      });
    return Response.json({ noteId: deletion.noteId, deleted: true }, { headers: noStore });
  });
}
