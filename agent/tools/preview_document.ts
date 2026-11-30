import { defineTool } from "eve/tools";
import { z } from "zod";
import { printDocumentSchema } from "../../apps/web/lib/print/document";
import { actingMember, callPrintService, printServiceError } from "../lib/printswarm";

export default defineTool({
  description:
    "Checks that a slip can print and reports its size. Nothing is printed. Use it when a slip is long or its layout matters.",
  inputSchema: z.object({ document: printDocumentSchema }),
  label: { start: () => "Check a slip" },
  async execute({ document }, ctx) {
    const response = await callPrintService("print-previews", { ...actingMember(ctx.session), document }, ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    const slip = (await response.json()) as { widthDots: number; heightDots: number };
    // The print head has 8 dots per millimeter.
    return { widthMillimeters: slip.widthDots / 8, lengthMillimeters: Math.round(slip.heightDots / 8) };
  },
});
