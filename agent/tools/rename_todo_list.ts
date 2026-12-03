import { defineTool } from "eve/tools";
import { z } from "zod";
import { maximumListNameCharacters } from "../../apps/web/lib/household/todo-limits";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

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
    const response = await callPrintService("todo-list-renames", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as { listId: string; name: string };
  },
});
