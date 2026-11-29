import { getVercelOidcToken } from "@vercel/oidc";

import { printerScope } from "./printer-environment.ts";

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
