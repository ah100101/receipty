import { defineTool } from "eve/tools";
import { z } from "zod";
import { todoTaskTagSchema, todoTaskTextSchema } from "@receipty/shared/todo-schemas";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Changes a task's words and its tag. Send both: the task's current tag to keep it, or an empty tag to remove it. A tag is one word, with no # sign.",
  inputSchema: z.object({
    taskId: z.uuid().describe("From list_todo_lists."),
    text: todoTaskTextSchema,
    tag: todoTaskTagSchema,
  }),
  label: {
    start: () => "Edit a task",
    complete: () => "Edited a task",
  },
  async execute(input, ctx) {
    return printServiceJson<{ taskId: string }>("todo-task-edits", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
  },
});
