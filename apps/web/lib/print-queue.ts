import { getVercelOidcToken } from "@vercel/oidc";
import { authenticatedDeviceId } from "./device-auth";

import { printerScope } from "./printer-environment";

export async function queueRequest(deviceId: string, suffix: string, init: RequestInit) {
  const region = process.env.PRINTSWARM_QUEUE_REGION ?? "iad1";
  if (!/^[a-z]{3}[1-9][0-9]*$/.test(region)) throw new Error("Set PRINTSWARM_QUEUE_REGION to a Vercel region");
  const headers = new Headers(init.headers);
  headers.set("Authorization", "Bearer " + await getVercelOidcToken());
  const scope = printerScope();
  if (process.env.VERCEL_ENV === "preview") headers.set("Vqs-Deployment-Id", process.env.VERCEL_DEPLOYMENT_ID!);
  const topic = scope ? `printswarm-${scope}-${deviceId}` : `printswarm-${deviceId}`;
  const url = `https://${region}.vercel-queue.com/api/v3/topic/${topic}${suffix}`;
  return fetch(url, { ...init, headers, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
}

const consumer = "/consumer/printer";
const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

async function readIdentifier(request: Request, field: string) {
  let body;
  try { body = await request.json(); } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const value = body?.[field];
  if (typeof value !== "string" || !value.length || value.length > 2048 || /[\x00-\x20\x7f]/.test(value) || value === "." || value === "..") return null;
  return value;
}

export async function poll(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return empty(401);
  // The local identity-only bench runs without a queue.
  if (process.env.PRINTSWARM_AUTH_ONLY_BENCH === "1" && !process.env.VERCEL) return empty(204);
  const result = await queueRequest(deviceId, consumer, { method: "POST",
    headers: { Accept: "application/x-ndjson", "Vqs-Visibility-Timeout-Seconds": "0" } });
  if (result.status === 204) return empty(204);
  if (result.status !== 200) throw new Error(`Queue poll failed with HTTP ${result.status}`);
  const { messageId } = await result.json();
  if (!messageId) throw new Error("Queue peek lacks a message ID");
  return Response.json({ jobId: messageId }, { headers: { "Cache-Control": "no-store" } });
}

export async function download(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return empty(401);
  const jobId = await readIdentifier(request, "jobId");
  if (!jobId) return empty(400);
  const result = await queueRequest(deviceId, consumer + "/id/" + encodeURIComponent(jobId), { method: "POST",
    headers: { Accept: "application/x-ndjson", "Vqs-Visibility-Timeout-Seconds": "120" } });
  if ([404, 409, 410].includes(result.status)) return empty(result.status);
  if (result.status !== 200) throw new Error(`Queue download failed with HTTP ${result.status}`);
  const message = await result.json();
  if (message.messageId !== jobId || !message.receiptHandle || message.contentType !== "application/octet-stream" || !message.body)
    throw new Error("Queue delivery missing receipt bytes or lease");
  const bytes = Buffer.from(message.body, "base64");
  return new Response(bytes, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(bytes.length),
    "X-Printswarm-Bytes": String(bytes.length), "Cache-Control": "no-store, no-transform", "X-Printswarm-Lease": message.receiptHandle } });
}

export async function acknowledge(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return empty(401);
  const receipt = await readIdentifier(request, "lease");
  if (!receipt) return empty(400);
  const result = await queueRequest(deviceId, consumer + "/lease/" + encodeURIComponent(receipt), { method: "DELETE" });
  if ([204, 400, 404, 409, 410].includes(result.status)) return empty(result.status);
  throw new Error(`Queue acknowledgment failed with HTTP ${result.status}`);
}
