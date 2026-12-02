import { boardEnrolled, hasPrinterEnrollmentKey } from "@/lib/printer-enrollment";
import { uuidPattern } from "@/lib/household/store";

/** Whether a board registered by `pnpm flash-printer` has joined Wi-Fi and enrolled its own key. */
export async function GET(request: Request, { params }: RouteContext<"/api/printer-enrollments/[deviceId]">) {
  const allowed = hasPrinterEnrollmentKey(request);
  if (allowed === null) return new Response(null, { status: 503 });
  if (!allowed) return new Response(null, { status: 401 });
  const { deviceId } = await params;
  if (!uuidPattern.test(deviceId)) return new Response(null, { status: 404 });
  const enrolled = await boardEnrolled(deviceId);
  if (enrolled === null) return new Response(null, { status: 404 });
  return Response.json({ enrolled }, { headers: { "cache-control": "no-store" } });
}
