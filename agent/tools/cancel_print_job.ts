import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Cancels one of this person's own pending, non-group print jobs before the printer downloads it. The app asks the person to confirm before canceling. Cannot run in scheduled tasks.",
  inputSchema: z.object({
    printJobId: z.uuid().describe("The UUID of the pending print job to cancel."),
    title: z.string().max(120).optional().describe("Short title of the receipt being canceled, shown on the confirmation card."),
  }),
  label: { start: () => "Cancel a print job" },
  approval: ({ session }) =>
    session.schedule
      ? { type: "denied", reason: "Scheduled tasks cannot cancel print jobs, because nobody is there to confirm." }
      : "user-approval",
  async execute({ printJobId }, ctx) {
    return printServiceJson<{
      id: string;
      state: string;
      createdAt: string;
      expiresAt: string;
      usbAcceptedAt: string | null;
    }>("print-job-cancellations", { ...actingMember(ctx.session), printJobId }, ctx.abortSignal);
  },
});
