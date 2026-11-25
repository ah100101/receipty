import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";
import { createTestPrinterClient } from "./test-printer-client.mjs";

const origin = process.env.PRINTSWARM_SERVICE_ORIGIN;
if (!origin || new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin)
  throw new Error("Set PRINTSWARM_SERVICE_ORIGIN to the canonical HTTPS origin");
const databaseUrl = process.env.DATABASE_URL_UNPOOLED;
if (!databaseUrl) throw new Error("Set DATABASE_URL_UNPOOLED to the direct connection for this deployment");
const relay = process.env.PRINTSWARM_BENCH_RELAY_URL;
if (relay && (new URL(relay).protocol !== "https:" || new URL(relay).origin !== relay))
  throw new Error("Set PRINTSWARM_BENCH_RELAY_URL to the bench HTTPS origin");
const bypass = relay ? undefined : process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (!relay && !bypass)
  throw new Error("Hosted tests require VERCEL_AUTOMATION_BYPASS_SECRET. The bench relay supplies it in relay mode.");
const database = postgres(databaseUrl, { max: 1, connect_timeout: 10 });
const { newPrinter, enrollment, sessionRequest, post, authenticate, admin } = createTestPrinterClient(
  origin, { ...process.env, DATABASE_URL: databaseUrl }, bypass, relay ?? origin,
);
const devices = [];
const shutdown = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => shutdown.abort());

try {
  const health = await fetch((relay ?? origin) + "/api/health", { headers: bypass ? { "x-vercel-protection-bypass": bypass } : {},
    redirect: "error", signal: AbortSignal.timeout(15000) });
  assert.equal(health.status, 200, "Health endpoint unreachable; check deployment protection");
  assert.equal((await health.json()).service, "printswarm-web");
  assert.equal((await post("poll", {})).status, 401, "An unsigned poll should be denied");
  for (let index = 0; index < 2; index++) {
    shutdown.signal.throwIfAborted();
    const printer = newPrinter();
    devices.push(printer);
    const body = enrollment(printer);
    assert.equal((await post("enroll", body)).status, 204, "Enrollment failed");
    assert.equal((await post("enroll", body)).status, 401, "The enrollment grant should be single-use");
  }
  const [first, second] = devices;
  const challenge = await sessionRequest(first);
  const session = await post("session", challenge);
  assert.equal(session.status, 200, "Session exchange failed");
  const { token } = await session.json();
  assert.equal((await post("session", challenge)).status, 401, "A consumed challenge should be denied");
  assert.equal((await post("poll", {}, token)).status, 204);
  assert.equal((await post("poll", {}, await authenticate(second))).status, 204);
  console.log("PASS  Two printers enrolled and polled. Consumed grants and challenges were denied.");

  const [clock] = await database`SELECT extract(epoch FROM (session_expires_at - now()))::float8 AS seconds
                                  FROM device_registration WHERE device_id = ${first.deviceId}`;
  assert.ok(clock && clock.seconds > 0 && clock.seconds <= 301, "Expected a live five-minute session");
  console.log(`Waiting ${Math.ceil(clock.seconds)} seconds for natural session expiry.`);
  await delay(Math.ceil(clock.seconds * 1000) + 1000, undefined, { signal: shutdown.signal });
  assert.equal((await post("poll", {}, token)).status, 401, "Expired token should be denied");
  const renewed = await authenticate(first);
  assert.equal((await post("poll", {}, renewed)).status, 204);
  const otherToken = await authenticate(second);
  assert.equal((await post("poll", {}, otherToken)).status, 204);
  console.log("PASS  The expired session was denied. The same registered key obtained a fresh session.");

  admin("revoke", first.deviceId);
  assert.equal((await post("poll", {}, renewed)).status, 401);
  assert.equal((await post("challenge", { deviceId: first.deviceId })).status, 401);
  assert.equal((await post("poll", {}, otherToken)).status, 204);
  console.log("PASS  Revocation denied the next poll and challenge while the second printer kept polling.");
} finally {
  try {
    if (devices.length) {
      const ids = devices.map(device => device.deviceId);
      const removed = await database`DELETE FROM device_registration WHERE device_id IN ${database(ids)} RETURNING device_id`;
      assert.equal(removed.length, ids.length, "Check cleanup of temporary printer identities");
      console.log(`Cleaned up ${removed.length} temporary printer identities.`);
    }
  } finally {
    await database.end();
  }
}
