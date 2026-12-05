import { revalidateTag } from "next/cache";
import { printerTag } from "@/lib/cache-tags";
import { authenticatedDeviceId } from "@/lib/device-auth";
import { closeOwnershipPeriod } from "@/lib/household/ownership";

/**
 * The board asks for this after its button was held for 30 seconds. The printer's current
 * household loses it, and the board then asks for a claim slip for the next one.
 */
export async function POST(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return new Response(null, { status: 401 });
  const closedPeriodIds = await closeOwnershipPeriod(deviceId);
  for (const periodId of closedPeriodIds) revalidateTag(printerTag(periodId), { expire: 0 });
  return new Response(null, { status: 204 });
}
