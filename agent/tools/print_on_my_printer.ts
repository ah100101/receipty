import { defineTool } from "eve/tools";
import { z } from "zod";
import { printDocumentSchema } from "../../apps/web/lib/print/document";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

export default defineTool({
  description:
    "Prints a slip on this person's own receipt printer. The app shows the person a 5-second countdown they can stop, so call this as soon as they ask for paper.",
  inputSchema: z.object({ document: printDocumentSchema }),
  label: { start: () => "Print a slip" },
  // In a chat every print waits for the person, and the app answers for them when its countdown
  // runs out. A scheduled slip has nobody watching, so it prints straight away.
  approval: ({ session }) => (session.schedule ? "not-applicable" : "user-approval"),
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
