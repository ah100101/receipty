import { defineTool } from "eve/tools";
import { z } from "zod";
import { maximumListNameCharacters } from "@receipty/shared/todo-limits";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Starts a new to-do list. A personal list is this person's alone. A shared list belongs to this printer, and everyone at it can read and change it. Returns the new list's ID for add_todo_tasks.",
  inputSchema: z.object({
    name: z.string().trim().min(1).max(maximumListNameCharacters),
    sharedWithThisPrinter: z.boolean().describe("True to share with everyone at this printer. False for a personal list."),
  }),
  label: {
    start: ({ name }) => `Start the list ${name}`,
    complete: ({ name }) => `Started the list ${name}`,
  },
  async execute(input, ctx) {
    return printServiceJson<{ listId: string }>("todo-list-creations", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
  },
});
