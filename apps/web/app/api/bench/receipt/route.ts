import { randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { scopedRegistration } from "../../../../db/schema";
import { deviceDatabase, secretHash } from "../../../../lib/device-store";
import { queueRequest } from "../../../../lib/queue-request";

import { printerScope } from "../../../../lib/printer-environment";
const deviceRegistration = scopedRegistration(printerScope());

// Only enabled on the staged operator bench, for one fixed receipt format.
export async function POST(request: Request) {
  const expected = process.env.PRINTSWARM_BENCH_PUBLISH_KEY_HASH;
  if (!expected || !/^[0-9a-f]{64}$/.test(expected)) return new Response(null, { status: 404 });
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get("authorization") ?? "");
  if (!token || !timingSafeEqual(Buffer.from(secretHash(token[1]), "hex"), Buffer.from(expected, "hex")))
    return new Response(null, { status: 401 });
  let body;
  try { body = await request.json(); } catch (error) {
    if (error instanceof SyntaxError) return new Response(null, { status: 400 });
    throw error;
  }
  const deviceId = body?.deviceId;
  if (typeof deviceId !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(deviceId))
    return new Response(null, { status: 400 });
  const [device] = await deviceDatabase().select({ id: deviceRegistration.deviceId }).from(deviceRegistration)
    .where(and(eq(deviceRegistration.deviceId, deviceId), isNull(deviceRegistration.revokedAt)));
  if (!device) return new Response(null, { status: 404 });
  const marker = randomBytes(4).toString("hex").toUpperCase();
  const bytes = Buffer.from(`\x1b@PRINTSWARM\nHosted queue test\nReceipt ${marker}\n\n\n\n\n\x1dV\x00`, "ascii");
  const result = await queueRequest(deviceId, "", { method: "POST", body: bytes,
    headers: { "Content-Type": "application/octet-stream", "Vqs-Retention-Seconds": body?.fixture === "short-lived" ? "60" : "604800" } });
  if (result.status === 202) return Response.json({ marker, deferred: true }, { status: 202 });
  if (result.status !== 201) throw new Error(`Queue publish failed with HTTP ${result.status}`);
  const { messageId } = await result.json();
  return Response.json({ jobId: messageId, marker }, { status: 201 });
}
