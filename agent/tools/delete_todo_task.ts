import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description: "Deletes one task from a list. To clear a finished task, prefer set_todo_task_completed unless the person asks to delete it.",
  inputSchema: z.object({ taskId: z.uuid().describe("From list_todo_lists.") }),
  label: {
    start: () => "Delete a task",
    complete: () => "Deleted a task",
  },
  async execute(input, ctx) {
    return printServiceJson<{ taskId: string; deleted: true }>("todo-task-deletions", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
  },
});
