import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, callPrintService, printServiceError } from "../lib/printswarm";

export default defineTool({
  description: "Checks a task off, or opens it again, on one of this person's to-do lists.",
  inputSchema: z.object({
    taskId: z.uuid().describe("From list_todo_lists."),
    completed: z.boolean().describe("true to check it off, false to open it again."),
  }),
  label: {
    start: ({ completed }) => (completed ? "Check off a task" : "Reopen a task"),
    complete: ({ completed }) => (completed ? "Checked off a task" : "Reopened a task"),
  },
  async execute(input, ctx) {
    const response = await callPrintService("todo-task-completions", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as { taskId: string; completed: boolean };
  },
});
