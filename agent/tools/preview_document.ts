import { defineTool, toolOutput, toolOutputPart } from "eve/tools";
import { z } from "zod";
import { agentPrintDocumentSchema } from "@receipty/shared/print-document";
import { actingMember, printServiceJson } from "../lib/receipty";
import { prepareAgentSlipForUpload } from "../lib/slip-images";

type SlipPreviewOutput = {
  widthMillimeters: number;
  lengthMillimeters: number;
  pngBase64: string;
};

export default defineTool({
  description:
    "Checks that a receipt can print, reports its length and shows you a picture of it exactly as it will print. Nothing is printed. Use it when the layout matters, then fix what looks wrong before printing.",
  inputSchema: z.object({ document: agentPrintDocumentSchema }),
  async execute({ document }, ctx): Promise<SlipPreviewOutput> {
    const prepared = await prepareAgentSlipForUpload(document, () => ctx.getSandbox(), ctx.abortSignal);
    const slip = await printServiceJson<{ widthDots: number; heightDots: number; pngBase64: string }>(
      "print-previews",
      { ...actingMember(ctx.session), document: prepared.document, uploads: prepared.uploads },
      ctx.abortSignal,
    );
    // The print head has 8 dots per millimeter.
    return {
      widthMillimeters: slip.widthDots / 8,
      lengthMillimeters: Math.round(slip.heightDots / 8),
      pngBase64: slip.pngBase64,
    };
  },
  label: {
    start: () => "Checking a receipt",
    complete: (_input, output: SlipPreviewOutput) => `Checked a receipt · ${output.lengthMillimeters} mm long`,
  },
  toModelOutput(output) {
    return toolOutput.content([
      toolOutputPart.text(`The receipt is ${output.widthMillimeters} mm wide and ${output.lengthMillimeters} mm long:`),
      toolOutputPart.file(output.pngBase64, { mediaType: "image/png" }),
    ]);
  },
});
