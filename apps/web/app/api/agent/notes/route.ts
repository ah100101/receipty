import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { serviceOrigin } from "@/lib/environment";
import { listNotes } from "@/lib/household/notes";
import { noStore } from "@/lib/print/http";

export async function POST(request: Request) {
  return withAgentMember(request, actingMemberSchema, async (_member, person) => {
    const notes = (await listNotes(person)).map((entry) => ({
      id: entry.id,
      title: entry.title,
      body: entry.body,
      sharedWithPrinter: entry.printer?.name ?? null,
      liveNoteUrl: `${serviceOrigin()}/notes/${entry.id}`,
      updatedAt: entry.updatedAt.toISOString(),
    }));
    return Response.json({ notes }, { headers: noStore });
  });
}
