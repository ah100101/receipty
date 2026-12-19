import { connection } from "next/server";
import { authenticatedDeviceId } from "@/lib/device-auth";
import { streamEligibleFirmwareBinary } from "@/lib/firmware-ota";

export const maxDuration = 120;

const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Streams a signed firmware binary from private Vercel Blob to an authenticated, eligible board. */
export async function GET(request: Request) {
  await connection();
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return empty(401);
  const version = new URL(request.url).searchParams.get("version") ?? "";
  const response = await streamEligibleFirmwareBinary(deviceId, version);
  return response ?? empty(404);
}
