import { defineTool } from "eve/tools";
import { z } from "zod";
import { noteBodySchema, noteTitleSchema } from "@receipty/shared/note-schemas";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Creates a new note. A personal note is this person's alone. A shared note belongs to this printer, and everyone at it can read and edit it. Plain text only (no Markdown).",
  inputSchema: z.object({
    title: noteTitleSchema,
    body: noteBodySchema.default("").describe("Plain text body of the note. Line breaks are kept."),
    sharedWithThisPrinter: z.boolean().describe("True to share with everyone at this printer. False for a personal note."),
  }),
  label: {
    start: ({ title }) => `Save note ${title}`,
    complete: ({ title }) => `Saved note ${title}`,
  },
  async execute(input, ctx) {
    return printServiceJson<{ noteId: string }>("note-creations", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
  },
});
