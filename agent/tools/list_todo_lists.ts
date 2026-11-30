import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, callPrintService, printServiceError } from "../lib/printswarm";

type TodoLists = {
  lists: {
    id: string;
    name: string;
    /** The printer a shared list belongs to. Null for the person's own list. */
    sharedWithPrinter: string | null;
    liveListUrl: string;
    tasks: { id: string; text: string; tag: string; completed: boolean }[];
  }[];
};

export default defineTool({
  description:
    "Reads every to-do list this person can open, with each task, its tag and whether it is done. Personal lists are theirs alone. Shared lists belong to a printer and everyone at it. Filter by tag yourself.",
  inputSchema: z.object({}),
  label: {
    start: () => "Read to-do lists",
    complete: (_input, output: TodoLists) => `Read ${output.lists.length} to-do ${output.lists.length === 1 ? "list" : "lists"}`,
  },
  async execute(_input, ctx) {
    const response = await callPrintService("todo-lists", actingMember(ctx.session), ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as TodoLists;
  },
});
