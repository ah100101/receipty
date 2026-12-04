import { z } from "zod";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { resolvePreviewSlip } from "@/lib/agent/slip-uploads";
import { memberPrinters } from "@/lib/household/membership";
import { printDocumentLimits, uploadedPrintDocumentSchema } from "@receipty/shared/print-document";
import { noStore, renderProblem } from "@/lib/print/http";
import { encodePng, paperWidthDots, renderPrintDocument } from "@/lib/print/render";

const previewRequestSchema = actingMemberSchema.extend({
  document: uploadedPrintDocumentSchema,
  uploads: z.array(z.string().min(1)).max(printDocumentLimits.maximumImagesPerDocument).default([]),
});

/** Lays a document out as it would print, and returns its size and a picture of it. Nothing is stored or printed. */
export async function POST(request: Request) {
  const previewRequest = await readAgentServiceRequest(request, previewRequestSchema);
  if (previewRequest instanceof Response) return previewRequest;
  const [printer] = await memberPrinters(previewRequest.userId, previewRequest.ownershipPeriodId);
  if (!printer) return notAMember();
  try {
    const { document, readImageBytes } = await resolvePreviewSlip(
      { userId: previewRequest.userId },
      previewRequest.document,
      previewRequest.uploads,
    );
    const slip = await renderPrintDocument(document, undefined, undefined, readImageBytes);
    const png = await encodePng(slip);
    return Response.json(
      { widthDots: paperWidthDots, heightDots: slip.heightDots, pngBase64: png.toString("base64") },
      { headers: noStore },
    );
  } catch (error) {
    return renderProblem(error);
  }
}
