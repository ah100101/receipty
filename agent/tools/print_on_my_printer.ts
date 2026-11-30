import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";
import { printDocumentSchema } from "../../apps/web/lib/print/document";
import { actingMember, callPrintService, printServiceError } from "../lib/printswarm";

export default defineTool({
  description:
    "Prints a slip on this person's own receipt printer. The app shows the person a 5-second countdown they can stop, so call this as soon as they ask for paper.",
  inputSchema: z.object({ document: printDocumentSchema }),
  label: { start: () => "Print a slip" },
  // Every print waits for the person. The app answers for them when its countdown runs out.
  approval: always(),
  async execute({ document }, ctx) {
    // The call ID is the idempotency key, so a step that runs twice still prints one slip.
    const response = await callPrintService(
      "print-jobs",
      { ...actingMember(ctx.session), document, idempotencyKey: ctx.callId },
      ctx.abortSignal,
    );
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as { id: string; state: string; createdAt: string; expiresAt: string };
  },
});
