import { defineTool, toolOutput, toolOutputPart } from "eve/tools";
import { z } from "zod";
import { printDocumentSchema } from "../../apps/web/lib/print/document";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

export default defineTool({
  description:
    "Checks that a slip can print, reports its length and shows you a picture of it exactly as it will print. Nothing is printed. Use it when the layout matters, then fix what looks wrong before printing.",
  inputSchema: z.object({ document: printDocumentSchema }),
  label: { start: () => "Check a slip" },
  async execute({ document }, ctx) {
    const response = await callPrintService("print-previews", { ...actingMember(ctx.session), document }, ctx.abortSignal);
    if (!response.ok) throw await printServiceError(response);
    const slip = (await response.json()) as { widthDots: number; heightDots: number; pngBase64: string };
    // The print head has 8 dots per millimeter.
    return { widthMillimeters: slip.widthDots / 8, lengthMillimeters: Math.round(slip.heightDots / 8), pngBase64: slip.pngBase64 };
  },
  toModelOutput(output) {
    return toolOutput.content([
      toolOutputPart.text(`The slip is ${output.widthMillimeters} mm wide and ${output.lengthMillimeters} mm long:`),
      toolOutputPart.file(output.pngBase64, { mediaType: "image/png" }),
    ]);
  },
});
