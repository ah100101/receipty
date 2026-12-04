import { defineTool } from "eve/tools";
import { z } from "zod";
import { maximumListNameCharacters } from "@receipty/shared/todo-limits";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description: "Renames one of this person's to-do lists.",
  inputSchema: z.object({
    listId: z.uuid().describe("From list_todo_lists."),
    name: z.string().trim().min(1).max(maximumListNameCharacters),
  }),
  label: {
    start: ({ name }) => `Rename a list to ${name}`,
    complete: ({ name }) => `Renamed a list to ${name}`,
  },
  async execute(input, ctx) {
    return printServiceJson<{ listId: string; name: string }>("todo-list-renames", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
  },
});
