import { defineTool } from "eve/tools";
import { z } from "zod";
import { printJobStateSchema } from "@receipty/shared/print-document";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Lists recent print jobs visible to this person on their printer, newest first, with each job's title, state, and delivery status.",
  inputSchema: z.object({
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .optional()
      .describe("How many recent jobs to return, from 1 to 50. Defaults to 20."),
    state: printJobStateSchema.optional().describe("Optional filter for a specific job state."),
  }),
  label: {
    start: () => "Checking print jobs",
    complete: () => "Checked print jobs",
  },
  async execute({ limit, state }, ctx) {
    return printServiceJson<{
      jobs: {
        id: string;
        title: string;
        state: string;
        delivery: string;
        quietEndsAt: string | null;
        createdAt: string;
        expiresAt: string;
        usbAcceptedAt: string | null;
      }[];
    }>(
      "print-job-list",
      {
        ...actingMember(ctx.session),
        ...(limit !== undefined ? { limit } : {}),
        ...(state !== undefined ? { state } : {}),
      },
      ctx.abortSignal,
    );
  },
});
