import { revalidateTag } from "next/cache";
import { printerTag } from "@/lib/cache-tags";
import {
  authorizeOperator,
  operatorAuthErrorResponse,
  revokeDeviceRegistration,
} from "@/lib/printer-enrollment";
import { isUuid } from "@/lib/uuid";

const noStoreHeaders = { "cache-control": "no-store" };

/** Revokes a board permanently and closes any active printer ownership period on it. */
export async function DELETE(request: Request, { params }: RouteContext<"/api/operator/printers/[deviceId]">) {
  const authStatus = await authorizeOperator(request);
  if (authStatus !== "verified") return operatorAuthErrorResponse(authStatus);
  const { deviceId } = await params;
  if (!isUuid(deviceId)) {
    return Response.json({ error: "Device ID must be a valid UUID." }, { status: 400, headers: noStoreHeaders });
  }
  const result = await revokeDeviceRegistration(deviceId);
  if (!result.found) {
    return Response.json({ error: "Unknown device ID." }, { status: 404, headers: noStoreHeaders });
  }
  for (const periodId of result.closedPeriodIds) {
    revalidateTag(printerTag(periodId), { expire: 0 });
  }
  return Response.json(
    { deviceId, revoked: true, alreadyRevoked: result.alreadyRevoked },
    { headers: noStoreHeaders },
  );
}
