import { connection } from "next/server";
import { serviceOrigin } from "@/lib/environment";
import {
  listFirmwareStatus,
  pauseFirmwareRollout,
  publishFirmwareRelease,
  rolloutFirmwareRelease,
  setCanaryTarget,
} from "@/lib/firmware-ota";
import { authorizeOperator, operatorAuthErrorResponse } from "@/lib/printer-enrollment";
import { isUuid } from "@/lib/uuid";
import { maxFirmwareImageBytes } from "@receipty/shared/firmware-ota";

export const maxDuration = 120;

const noStoreHeaders = { "cache-control": "no-store" };

/** Lists published firmware releases, active fleet target, and board firmware versions. */
export async function GET(request: Request) {
  await connection();
  const authStatus = await authorizeOperator(request);
  if (authStatus !== "verified") return operatorAuthErrorResponse(authStatus);
  const status = await listFirmwareStatus();
  return Response.json(
    {
      environment: process.env.VERCEL_ENV ?? "development",
      origin: serviceOrigin(),
      ...status,
    },
    { headers: noStoreHeaders },
  );
}

/** Publishes a signed firmware binary to private Vercel Blob (no TTL) and Postgres. */
export async function POST(request: Request) {
  const authStatus = await authorizeOperator(request);
  if (authStatus !== "verified") return operatorAuthErrorResponse(authStatus);

  const version = request.headers.get("x-receipty-firmware-version")?.trim() ?? "";
  const rawBuild = request.headers.get("x-receipty-firmware-build")?.trim() ?? "";
  const sha256 = request.headers.get("x-receipty-firmware-sha256")?.trim().toLowerCase() ?? "";
  const signature = request.headers.get("x-receipty-firmware-signature")?.trim() ?? "";
  const build = /^\d+$/.test(rawBuild) ? Number(rawBuild) : NaN;

  const declaredLength = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > maxFirmwareImageBytes) {
    return Response.json(
      { error: `Firmware binary exceeds ${maxFirmwareImageBytes} bytes.` },
      { status: 413, headers: noStoreHeaders },
    );
  }
  const binaryBytes = Buffer.from(await request.arrayBuffer());
  if (binaryBytes.length > maxFirmwareImageBytes) {
    return Response.json(
      { error: `Firmware binary exceeds ${maxFirmwareImageBytes} bytes.` },
      { status: 413, headers: noStoreHeaders },
    );
  }

  const result = await publishFirmwareRelease({ version, build, sha256, signature, binaryBytes });
  if (result.status === "unconfigured") {
    return Response.json({ error: result.error }, { status: 503, headers: noStoreHeaders });
  }
  if (result.status === "invalid") {
    return Response.json({ error: result.error }, { status: 400, headers: noStoreHeaders });
  }
  if (result.status === "conflict") {
    return Response.json({ error: result.error }, { status: 409, headers: noStoreHeaders });
  }
  return Response.json(
    { release: result.release, alreadyPublished: result.alreadyPublished },
    { headers: noStoreHeaders },
  );
}

/** Controls canary targeting, fleet rollout promotion, and rollout pause. */
export async function PATCH(request: Request) {
  const authStatus = await authorizeOperator(request);
  if (authStatus !== "verified") return operatorAuthErrorResponse(authStatus);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Expected a JSON action payload." }, { status: 400, headers: noStoreHeaders });
  }
  const payload = body as Record<string, unknown>;
  if (payload.action === "canary") {
    if (!isUuid(payload.deviceId) || (payload.version !== null && typeof payload.version !== "string")) {
      return Response.json(
        { error: "Canary requires a valid deviceId UUID and version string (or null to clear)." },
        { status: 400, headers: noStoreHeaders },
      );
    }
    const result = await setCanaryTarget({ deviceId: payload.deviceId, version: payload.version });
    return result.ok
      ? Response.json({ ok: true, message: result.message }, { headers: noStoreHeaders })
      : Response.json({ error: result.error }, { status: result.status, headers: noStoreHeaders });
  }
  if (payload.action === "rollout") {
    if (typeof payload.version !== "string" || (payload.force !== undefined && typeof payload.force !== "boolean")) {
      return Response.json(
        { error: "Rollout requires a version string and optional boolean force flag." },
        { status: 400, headers: noStoreHeaders },
      );
    }
    const result = await rolloutFirmwareRelease({ version: payload.version, force: payload.force });
    return result.ok
      ? Response.json({ ok: true, message: result.message }, { headers: noStoreHeaders })
      : Response.json({ error: result.error }, { status: result.status, headers: noStoreHeaders });
  }
  if (payload.action === "pause") {
    const result = await pauseFirmwareRollout();
    return result.ok
      ? Response.json({ ok: true, message: result.message }, { headers: noStoreHeaders })
      : Response.json({ error: result.error }, { status: result.status, headers: noStoreHeaders });
  }
  return Response.json(
    { error: 'Unknown action. Expected "canary", "rollout", or "pause".' },
    { status: 400, headers: noStoreHeaders },
  );
}
