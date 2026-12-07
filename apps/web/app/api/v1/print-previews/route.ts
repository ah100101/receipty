import { authorizeRequest, readPrintDocument, renderProblem } from "@/lib/print/http";
import { noStore } from "@/lib/http";
import { assertPrintableMediaOwnedBy, encodePng, renderPrintDocument } from "@/lib/print/render";

/** Renders a document exactly as it would print and returns the image. Nothing is stored or printed. */
export async function POST(request: Request) {
  const authority = await authorizeRequest(request);
  if (authority instanceof Response) return authority;
  const document = await readPrintDocument(request);
  if (document instanceof Response) return document;
  let png: Buffer;
  try {
    await assertPrintableMediaOwnedBy({ userId: authority.userId }, document);
    png = await encodePng(await renderPrintDocument(document));
  } catch (error) {
    return renderProblem(error);
  }
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", ...noStore } });
}
