import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Checks whether this person's receipt printer is online, offline, or in quiet hours (napping), when it last checked in, and how many pending print jobs are waiting.",
  inputSchema: z.object({}),
  label: {
    start: () => "Checking printer status",
    complete: () => "Checked printer status",
  },
  async execute(_input, ctx) {
    return printServiceJson<{
      state: "online" | "offline" | "napping";
      lastSeenAt: string | null;
      quietEndsAt: string | null;
      pendingJobCount: number;
    }>("printer-status", actingMember(ctx.session), ctx.abortSignal);
  },
});
