import { defineTool, toolOutput, toolOutputPart } from "eve/tools";
import { z } from "zod";
import { printDocumentSchema } from "@receipty/shared/print-document";
import { actingMember, printServiceJson } from "../lib/receipty";

export default defineTool({
  description:
    "Checks that a slip can print, reports its length and shows you a picture of it exactly as it will print. Nothing is printed. Use it when the layout matters, then fix what looks wrong before printing.",
  inputSchema: z.object({ document: printDocumentSchema }),
  label: { start: () => "Check a slip" },
  async execute({ document }, ctx) {
    const slip = await printServiceJson<{ widthDots: number; heightDots: number; pngBase64: string }>(
      "print-previews",
      { ...actingMember(ctx.session), document },
      ctx.abortSignal,
    );
    // The print head has 8 dots per millimeter.
    return {
      widthMillimeters: slip.widthDots / 8,
      lengthMillimeters: Math.round(slip.heightDots / 8),
      pngBase64: slip.pngBase64,
    };
  },
  toModelOutput(output) {
    return toolOutput.content([
      toolOutputPart.text(`The slip is ${output.widthMillimeters} mm wide and ${output.lengthMillimeters} mm long:`),
      toolOutputPart.file(output.pngBase64, { mediaType: "image/png" }),
    ]);
  },
});
