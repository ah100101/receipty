import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

export default defineTool({
  description:
    "Deletes a whole to-do list and its tasks. A shared list goes for everyone at its printer. It cannot be undone, so use it only when the person clearly asks to delete that list.",
  inputSchema: z.object({ listId: z.uuid().describe("From list_todo_lists.") }),
  label: {
    start: () => "Delete a list",
    complete: () => "Deleted a list",
  },
  async execute(input, ctx) {
    const response = await callPrintService("todo-list-deletions", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as { listId: string; deleted: true };
  },
});
