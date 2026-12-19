import { readSlipPage } from "@/lib/household/slip-pages";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { originalFileResponse } from "@/lib/media/media";

/** The full-size original of a photo on a slip, for someone who may open the slip's page. Anyone else gets 404. */
export async function GET(_request: Request, { params }: RouteContext<"/s/[slipId]/photos/[mediaId]">) {
  const { slipId, mediaId } = await params;
  const session = await householdSession();
  const slip = session && isUuid(slipId) && isUuid(mediaId) ? await readSlipPage({ userId: session.user.id }, slipId) : null;
  if (!slip?.photos.some((photo) => photo.mediaId === mediaId && photo.kept))
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const fileDate = (slip.printedAt ?? slip.submittedAt).toISOString().slice(0, 10);
  return originalFileResponse(mediaId, `receipty-${fileDate}.jpg`);
}
