import { defineTool } from "eve/tools";
import { z } from "zod";
import { agentPrintDocumentSchema, type PrintDocument } from "@receipty/shared/print-document";
import { actingMember, printServiceJson, toolIdempotencyKey } from "../lib/receipty";
import { prepareAgentSlipForUpload } from "../lib/slip-images";

export default defineTool({
  description:
    "Prints a receipt immediately on this person's own receipt printer. Call this when they ask for paper (or in a scheduled task that asks to print).",
  inputSchema: z.object({ document: agentPrintDocumentSchema }),
  label: { start: () => "Print a receipt" },
  async execute({ document }, ctx) {
    const idempotencyKey = toolIdempotencyKey(ctx);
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
