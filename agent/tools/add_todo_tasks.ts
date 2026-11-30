import { defineTool } from "eve/tools";
import { z } from "zod";
import { maximumTagCharacters, maximumTaskCharacters, tagPattern } from "../../apps/web/lib/household/todo-limits";
import { actingMember, callPrintService, printServiceError } from "../lib/printswarm";

export default defineTool({
  description:
    "Adds tasks to one of this person's to-do lists, in order. A tag is one optional word, such as a person's name or a store, with no # sign.",
  inputSchema: z.object({
    listId: z.uuid().describe("From list_todo_lists."),
    tasks: z
      .array(
        z.object({
          text: z.string().trim().min(1).max(maximumTaskCharacters),
          tag: z.union([z.literal(""), z.string().max(maximumTagCharacters).regex(tagPattern)]),
        }),
      )
      .min(1)
      .max(50),
  }),
  label: {
    start: ({ tasks }) => (tasks.length === 1 ? "Add a task" : `Add ${tasks.length} tasks`),
    complete: ({ tasks }) => (tasks.length === 1 ? "Added a task" : `Added ${tasks.length} tasks`),
  },
  async execute(input, ctx) {
    const response = await callPrintService("todo-tasks", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as { added: number };
  },
});
