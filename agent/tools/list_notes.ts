import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, printServiceJson } from "../lib/receipty";

type NotesResponse = {
  notes: {
    id: string;
    title: string;
    body: string;
    sharedWithPrinter: string | null;
    liveNoteUrl: string;
    updatedAt: string;
  }[];
};

export default defineTool({
  description:
    "Reads every note this person can open, with its title, body, scope and live URL. Personal notes are theirs alone. Shared notes belong to a printer and everyone at it.",
  inputSchema: z.object({}),
  label: {
    start: () => "Read notes",
    complete: (_input, output: NotesResponse) => `Read ${output.notes.length} ${output.notes.length === 1 ? "note" : "notes"}`,
  },
  async execute(_input, ctx) {
    return printServiceJson<NotesResponse>("notes", actingMember(ctx.session), ctx.abortSignal);
  },
});
