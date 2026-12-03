import { fullModeMember } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { maximumOriginalBytes, saveOriginal } from "@/lib/media/media";

const noStore = { "Cache-Control": "no-store" };

/**
 * Keeps the full-size original of a photo the person just stored, so its slip can link to it. The
 * camera sends it as a JPEG body. A server action cannot carry it: their bodies stop at 1 MB.
 */
export async function PUT(request: Request, { params }: RouteContext<"/media/[mediaId]/original">) {
  const { mediaId } = await params;
  const member = await fullModeMember();
  if (!member) return new Response(null, { status: 401, headers: noStore });
  if (Number(request.headers.get("content-length")) > maximumOriginalBytes)
    return new Response(null, { status: 413, headers: noStore });
  const saved = isUuid(mediaId) && (await saveOriginal(member, mediaId, Buffer.from(await request.arrayBuffer())));
  return new Response(null, { status: saved ? 204 : 404, headers: noStore });
}
