import { createPublicKey, verify } from "node:crypto";
import { deviceDatabase, randomSecret, secretHash } from "./device-store";

const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function denied() {
  return new Response(null, { status: 401 });
}

type DeviceRequest = Record<string, unknown> & { deviceId: string };

async function readDeviceRequest(request: Request): Promise<DeviceRequest | null> {
  let data;
  try {
    data = await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  if (typeof data?.deviceId !== "string" || !uuidPattern.test(data.deviceId)) return null;
  return data;
}

function validProof(publicKey: unknown, signature: unknown, operation: string, deviceId: string, nonce: string) {
  if (typeof publicKey !== "string" || !/^[A-Za-z0-9_-]{122}$/.test(publicKey)) return false;
  if (typeof signature !== "string" || !/^[A-Za-z0-9_-]{10,96}$/.test(signature)) return false;
  const origin = process.env.PRINTSWARM_SERVICE_ORIGIN;
  if (!origin) throw new Error("Device authentication requires PRINTSWARM_SERVICE_ORIGIN");
  let key;
  try {
    key = createPublicKey({ key: Buffer.from(publicKey, "base64url"), format: "der", type: "spki" });
  } catch (error) {
    if (error instanceof Error && "code" in error) return false;
    throw error;
  }
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") return false;
  if (key.export({ format: "der", type: "spki" }).toString("base64url") !== publicKey) return false;
  const message = ["printswarm-v1", origin, operation, deviceId, nonce].join("\n");
  return verify("sha256", Buffer.from(message), key, Buffer.from(signature, "base64url"));
}

export async function enroll(request: Request) {
  const body = await readDeviceRequest(request);
  if (!body || typeof body.grant !== "string" || !secretPattern.test(body.grant) ||
      typeof body.publicKey !== "string" ||
      !validProof(body.publicKey, body.signature, "enroll", body.deviceId, body.grant)) return denied();
  const database = deviceDatabase();
  try {
    const updated = await database`
      UPDATE device_registration SET public_key = ${body.publicKey}, grant_hash = NULL
      WHERE device_id = ${body.deviceId} AND grant_hash = ${secretHash(body.grant)}
        AND grant_expires_at > now() AND revoked_at IS NULL
      RETURNING device_id
    `;
    return updated.length ? new Response(null, { status: 204 }) : denied();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "23505") return denied();
    throw error;
  }
}

export async function challenge(request: Request) {
  const body = await readDeviceRequest(request);
  if (!body) return denied();
  const database = deviceDatabase();
  // Concurrent requests share one unexpired challenge until a session consumes it.
  const rows = await database`
    UPDATE device_registration SET
      challenge = CASE WHEN challenge_expires_at > now() THEN challenge ELSE ${randomSecret()} END,
      challenge_expires_at = CASE WHEN challenge_expires_at > now() THEN challenge_expires_at
                                  ELSE now() + interval '1 minute' END
    WHERE device_id = ${body.deviceId} AND public_key IS NOT NULL AND revoked_at IS NULL
    RETURNING challenge
  `;
  return rows.length ? Response.json({ challenge: rows[0].challenge }) : denied();
}

export async function session(request: Request) {
  const body = await readDeviceRequest(request);
  if (!body || typeof body.challenge !== "string" || !secretPattern.test(body.challenge)) return denied();
  const database = deviceDatabase();
  const rows = await database`
    SELECT public_key FROM device_registration WHERE device_id = ${body.deviceId}
      AND challenge = ${body.challenge} AND challenge_expires_at > now() AND revoked_at IS NULL
  `;
  if (!rows.length || !validProof(rows[0].public_key, body.signature, "session", body.deviceId, body.challenge)) return denied();

  const token = randomSecret();
  const updated = await database`
    UPDATE device_registration SET session_hash = ${secretHash(token)},
      session_expires_at = now() + interval '5 minutes', challenge = NULL, challenge_expires_at = NULL
    WHERE device_id = ${body.deviceId} AND challenge = ${body.challenge}
      AND challenge_expires_at > now() AND revoked_at IS NULL
    RETURNING device_id
  `;
  return updated.length ? Response.json({ token }, { headers: { "Cache-Control": "no-store" } }) : denied();
}

export async function poll(request: Request) {
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(request.headers.get("authorization") ?? "");
  if (!match) return denied();
  const database = deviceDatabase();
  const rows = await database`
    SELECT device_id FROM device_registration WHERE session_hash = ${secretHash(match[1])}
      AND session_expires_at > now() AND revoked_at IS NULL
  `;
  return rows.length ? new Response(null, { status: 204 }) : denied();
}
