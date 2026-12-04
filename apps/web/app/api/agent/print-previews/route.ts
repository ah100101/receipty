import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { memberPrinters } from "@/lib/household/membership";
import { printDocumentSchema } from "@receipty/shared/print-document";
import { noStore, renderProblem } from "@/lib/print/http";
import { encodePng, paperWidthDots, renderPrintDocument } from "@/lib/print/render";

const previewRequestSchema = actingMemberSchema.extend({ document: printDocumentSchema });

/** Lays a document out as it would print, and returns its size and a picture of it. Nothing is stored or printed. */
export async function POST(request: Request) {
  const previewRequest = await readAgentServiceRequest(request, previewRequestSchema);
  if (previewRequest instanceof Response) return previewRequest;
  const [printer] = await memberPrinters(previewRequest.userId, previewRequest.ownershipPeriodId);
  if (!printer) return notAMember();
  try {
    const slip = await renderPrintDocument(previewRequest.document);
    const png = await encodePng(slip);
    return Response.json(
      { widthDots: paperWidthDots, heightDots: slip.heightDots, pngBase64: png.toString("base64") },
      { headers: noStore },
    );
  } catch (error) {
    return renderProblem(error);
  }
}
