import { defineTool } from "eve/tools";
import { z } from "zod";
import { noteBodySchema, noteTitleSchema } from "@receipty/shared/note-schemas";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Updates a note's title and full body. Read the note with list_notes first so you keep any text the person did not ask to change. Plain text only (no Markdown).",
  inputSchema: z.object({
    noteId: z.uuid().describe("From list_notes."),
    title: noteTitleSchema,
    body: noteBodySchema.describe("Full updated plain-text body of the note."),
  }),
  label: {
    start: ({ title }) => `Update note ${title}`,
    complete: ({ title }) => `Updated note ${title}`,
  },
  async execute(input, ctx) {
    return printServiceJson<{ noteId: string; updatedAt: string }>(
      "note-edits",
      { ...actingMember(ctx.session), ...input },
      ctx.abortSignal,
    );
  },
});
