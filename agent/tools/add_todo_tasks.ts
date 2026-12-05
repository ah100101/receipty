import { defineTool } from "eve/tools";
import { z } from "zod";
import { todoTaskInputSchema } from "@receipty/shared/todo-schemas";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Adds tasks to one of this person's to-do lists, in order. A tag is one optional word, such as a person's name or a store, with no # sign.",
  inputSchema: z.object({
    listId: z.uuid().describe("From list_todo_lists."),
    tasks: z.array(todoTaskInputSchema).min(1).max(50),
  }),
  label: {
    start: ({ tasks }) => (tasks.length === 1 ? "Add a task" : `Add ${tasks.length} tasks`),
    complete: ({ tasks }) => (tasks.length === 1 ? "Added a task" : `Added ${tasks.length} tasks`),
  },
  async execute(input, ctx) {
    return printServiceJson<{ added: number }>("todo-tasks", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
  },
});
