import { createHash } from "node:crypto";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { agentPrintDocumentSchema, type PrintDocument } from "@receipty/shared/print-document";
import { actingMember, printServiceJson } from "../lib/receipty";
import { prepareAgentSlipForUpload } from "../lib/slip-images";

export default defineTool({
  description:
    "Prints a slip on this person's own receipt printer. The app shows the person a 5-second countdown they can stop, so call this as soon as they ask for paper.",
  inputSchema: z.object({ document: agentPrintDocumentSchema }),
  label: { start: () => "Print a slip" },
  // In a chat every print waits for the person, and the app answers for them when its countdown
  // runs out. A scheduled task has nobody watching, so it prints straight away.
  approval: ({ session }) => (session.schedule ? "not-applicable" : "user-approval"),
  async execute({ document }, ctx) {
    // Combine session ID and call ID so retries within a step are idempotent without colliding across sessions.
    const idempotencyKey = createHash("sha256").update(`${ctx.session.id}:${ctx.callId}`).digest("base64url");
    const prepared = await prepareAgentSlipForUpload(document, () => ctx.getSandbox(), ctx.abortSignal);
    return printServiceJson<{
      id: string;
      state: string;
      createdAt: string;
      expiresAt: string;
      usbAcceptedAt: string | null;
      document: PrintDocument;
    }>(
      "print-jobs",
      { ...actingMember(ctx.session), document: prepared.document, uploads: prepared.uploads, idempotencyKey },
      ctx.abortSignal,
    );
  },
});
