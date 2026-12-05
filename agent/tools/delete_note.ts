import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Deletes a note. A shared note goes for everyone at its printer. It cannot be undone, so use it only when the person clearly asks to delete that note.",
  inputSchema: z.object({ noteId: z.uuid().describe("From list_notes.") }),
  label: {
    start: () => "Delete a note",
    complete: () => "Deleted a note",
  },
  async execute(input, ctx) {
    return printServiceJson<{ noteId: string; deleted: true }>(
      "note-deletions",
      { ...actingMember(ctx.session), ...input },
      ctx.abortSignal,
    );
  },
});
