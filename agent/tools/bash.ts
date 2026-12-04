import { defineTool } from "eve/tools";
import { bash } from "eve/tools/bash";
import { z } from "zod";

const maximumTimeoutSeconds = 30;

export default defineTool({
  ...bash,
  description:
    "Runs a shell command in the isolated offline sandbox workspace (/workspace). Outbound network access is disabled — use web_search and web_fetch for the web. " +
    `Commands time out and are killed after at most ${maximumTimeoutSeconds} seconds. Unavailable during unattended scheduled tasks.`,
  inputSchema: z.object({
    command: z.string().min(1).describe("The shell command to run in /workspace."),
    timeout: z
      .number()
      .int()
      .min(1)
      .max(maximumTimeoutSeconds)
      .optional()
      .describe(
        `Seconds to wait before killing the command (1 to ${maximumTimeoutSeconds}, default ${maximumTimeoutSeconds}).`,
      ),
  }),
  approval: ({ session }) => (session.schedule ? "denied" : "not-applicable"),
  execute({ command, timeout }, ctx) {
    if (ctx.session.schedule) throw new Error("Shell commands are not available during unattended scheduled tasks.");
    const boundedTimeout = Math.min(Math.max(timeout ?? maximumTimeoutSeconds, 1), maximumTimeoutSeconds);
    return bash.execute({ command, timeout: boundedTimeout }, ctx);
  },
});
