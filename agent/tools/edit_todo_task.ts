import { defineTool } from "eve/tools";
import { z } from "zod";
import { maximumTagCharacters, maximumTaskCharacters, tagPattern } from "../../apps/web/lib/household/todo-limits";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

export default defineTool({
  description:
    "Changes a task's words and its tag. Send both: the task's current tag to keep it, or an empty tag to remove it. A tag is one word, with no # sign.",
  inputSchema: z.object({
    taskId: z.uuid().describe("From list_todo_lists."),
    text: z.string().trim().min(1).max(maximumTaskCharacters),
    tag: z.union([z.literal(""), z.string().max(maximumTagCharacters).regex(tagPattern)]),
  }),
  label: {
    start: () => "Edit a task",
    complete: () => "Edited a task",
  },
  async execute(input, ctx) {
    const response = await callPrintService("todo-task-edits", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as { taskId: string };
  },
});
