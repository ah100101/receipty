import { authenticatedDeviceId } from "@/lib/device-auth";
import { issueClaim } from "@/lib/household/claim-paper";
import { uuidPattern } from "@/lib/household/store";

export async function POST(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return new Response(null, { status: 401 });
  const body = await request.json().catch(() => null);
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => key !== "replacementRequest") ||
    (body.replacementRequest !== undefined &&
      (typeof body.replacementRequest !== "string" || !uuidPattern.test(body.replacementRequest)))
  )
    return new Response(null, { status: 400 });
  const issued = await issueClaim(deviceId, body.replacementRequest);
  return new Response(null, { status: issued ? 204 : 409 });
}
