import { defineTool } from "eve/tools";
import { z } from "zod";
import { maximumTagCharacters, maximumTaskCharacters, tagPattern } from "@receipty/shared/todo-limits";
import { actingMember, printServiceJson } from "../lib/receipty";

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
    return printServiceJson<{ taskId: string }>("todo-task-edits", { ...actingMember(ctx.session), ...input }, ctx.abortSignal);
  },
});
