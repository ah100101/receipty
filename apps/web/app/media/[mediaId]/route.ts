import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { mayViewMedia } from "@/lib/media/access";
import { mediaFileResponse } from "@/lib/media/media";

/** A stored photo or clip, for a signed-in person allowed to see it. Anyone else gets 404. */
export async function GET(_request: Request, { params }: RouteContext<"/media/[mediaId]">) {
  const { mediaId } = await params;
  const session = await householdSession();
  if (!session || !isUuid(mediaId) || !(await mayViewMedia({ userId: session.user.id }, mediaId)))
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return mediaFileResponse(mediaId);
}
