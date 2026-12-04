import { defineTool } from "eve/tools";
import { z } from "zod";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Inspects one visible print job on this printer, returning its state, delivery status, timestamps, and sanitized slip document. Note: photo slips and Photo Booth strips cannot be reprinted via print_on_my_printer.",
  inputSchema: z.object({
    printJobId: z.uuid().describe("The print job's UUID from list_print_jobs or print_on_my_printer."),
  }),
  label: { start: () => "Checking a print job" },
  async execute({ printJobId }, ctx) {
    return printServiceJson<{
      id: string;
      title: string;
      state: string;
      delivery: string;
      quietEndsAt: string | null;
      createdAt: string;
      expiresAt: string;
      usbAcceptedAt: string | null;
      document: Record<string, unknown>;
    }>("print-job-detail", { ...actingMember(ctx.session), printJobId }, ctx.abortSignal);
  },
});
