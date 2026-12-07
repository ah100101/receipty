import { fullModeEnabled } from "@/lib/environment";
import { memberPrinters } from "@/lib/household/membership";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { printDocumentSchema } from "@receipty/shared/print-document";
import { noStore } from "@/lib/http";
import { assertPrintableMediaOwnedBy, encodePng, PrintDocumentRenderError, renderPrintDocument } from "@/lib/print/render";

/** Renders a chat slip preview for a signed-in member of this printer. Nothing is stored or printed. */
export async function POST(request: Request, { params }: RouteContext<"/api/printers/[printerId]/print-previews">) {
  if (!fullModeEnabled()) return new Response(null, { status: 404, headers: noStore });
  const { printerId } = await params;
  if (!isUuid(printerId)) return Response.json({ outcome: "refused", reason: "This receipt cannot be shown." }, { status: 400, headers: noStore });
  const session = await householdSession();
  if (!session) return Response.json({ outcome: "refused", reason: "Sign in again to preview this receipt." }, { status: 401, headers: noStore });
  const [printer] = await memberPrinters(session.user.id, printerId);
  if (!printer) return Response.json({ outcome: "refused", reason: "You no longer have access to this printer." }, { status: 403, headers: noStore });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ outcome: "refused", reason: "This receipt cannot be shown." }, { status: 400, headers: noStore });
  }
  const parsed = printDocumentSchema.safeParse(body);
  if (!parsed.success)
    return Response.json({ outcome: "refused", reason: "This receipt cannot be shown." }, { status: 422, headers: noStore });
  try {
    await assertPrintableMediaOwnedBy({ userId: session.user.id }, parsed.data);
    const rendered = await renderPrintDocument(parsed.data);
    const png = await encodePng(rendered);
    return Response.json(
      {
        outcome: "rendered",
        pngDataUrl: "data:image/png;base64," + png.toString("base64"),
        widthDots: rendered.widthDots,
        heightDots: rendered.heightDots,
      },
      { headers: noStore },
    );
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return Response.json({ outcome: "refused", reason: error.message }, { status: 422, headers: noStore });
  }
}
