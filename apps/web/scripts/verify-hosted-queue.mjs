import assert from "node:assert/strict";
import postgres from "postgres";
import { createTestPrinterClient } from "./test-printer-client.mjs";

const origin = process.env.PRINTSWARM_SERVICE_ORIGIN;
const upstream = process.env.PRINTSWARM_BENCH_UPSTREAM_ORIGIN ?? origin;
const key = process.env.PRINTSWARM_BENCH_PUBLISH_KEY;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (!key || !bypass || !origin || !upstream || new URL(upstream).protocol !== "https:" || new URL(upstream).origin !== upstream)
  throw new Error("Set the HTTPS bench origin, canonical service origin, publisher key and protection bypass");

function publish(deviceId, token = key, fixture) {
  return fetch(upstream + "/api/bench/receipt", { method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { "content-type": "application/json", authorization: "Bearer " + token, "x-vercel-protection-bypass": bypass },
    body: JSON.stringify({ deviceId, fixture }) });
}
async function queueReceipt(deviceId, fixture) {
  const submitted = await publish(deviceId, key, fixture);
  assert.equal(submitted.status, 201, "Expected immediate publication of the bench receipt");
  const job = await submitted.json();
  assert.ok(job.jobId && /^[0-9A-F]{8}$/.test(job.marker));
  return job;
}

const [action, deviceId] = process.argv.slice(2);
if (action === "--queue-for" && deviceId) {
  const { marker } = await queueReceipt(deviceId);
  console.log("Queued paper marker", marker);
} else if (action === "--queue-expiry-pair-for" && deviceId) {
  const expired = await queueReceipt(deviceId, "short-lived");
  console.log("Queued 60-second paper marker", expired.marker);
  const fresh = await queueReceipt(deviceId);
  console.log("Queued seven-day paper marker", fresh.marker);
} else if (action) {
  throw new Error("Usage: verify-hosted-queue.mjs [--queue-for DEVICE_ID | --queue-expiry-pair-for DEVICE_ID]");
} else {
  const databaseUrl = process.env.DATABASE_URL_UNPOOLED;
  if (!databaseUrl) throw new Error("Set DATABASE_URL_UNPOOLED for the bench registrations");
  const database = postgres(databaseUrl, { max: 1 });
  const client = createTestPrinterClient(origin, { ...process.env, DATABASE_URL: databaseUrl }, bypass, upstream);
  const printers = [];
  try {
    for (let index = 0; index < 2; index++) {
      const printer = client.newPrinter();
      printers.push(printer);
      assert.equal((await client.post("enroll", client.enrollment(printer))).status, 204);
    }
    const [first, second] = printers;
    const job = await queueReceipt(first.deviceId);
    const other = await client.authenticate(second);
    assert.equal((await publish(first.deviceId, other)).status, 401);
    assert.equal((await client.post("poll", { deviceId: first.deviceId }, other)).status, 204);
    const denied = await client.post("download", { jobId: job.jobId, deviceId: first.deviceId }, other);
    assert.equal(denied.status, 404);
    assert.equal((await denied.arrayBuffer()).byteLength, 0);
    assert.equal((await client.post("download", { jobId: job.jobId })).status, 401);
    const owner = await client.authenticate(first);
    const poll = await client.post("poll", {}, owner);
    assert.equal(poll.status, 200);
    assert.equal((await poll.json()).jobId, job.jobId);
    const receipt = await client.post("download", { jobId: job.jobId }, owner);
    assert.equal(receipt.status, 200);
    assert.equal(receipt.headers.get("content-type"), "application/octet-stream");
    const receivedBytes = Buffer.from(await receipt.arrayBuffer());
    assert.equal(receipt.headers.get("x-printswarm-bytes"), String(receivedBytes.length));
    assert.deepEqual(receivedBytes, Buffer.from(`\x1b@PRINTSWARM\nHosted queue test\nReceipt ${job.marker}\n\n\n\n\n\x1dV\x00`, "ascii"));
    const lease = receipt.headers.get("x-printswarm-lease");
    assert.ok(lease);
    assert.equal((await client.post("acknowledge", { lease })).status, 401);
    assert.equal((await client.post("acknowledge", { lease, deviceId: first.deviceId }, other)).status, 409);
    assert.equal((await client.post("acknowledge", { lease }, owner)).status, 204);
    assert.equal((await client.post("poll", {}, owner)).status, 204);
    console.log("PASS  A received the expected ESC/POS bytes and acknowledged. B could not publish, poll A's topic, download A's job or acknowledge A's live lease.");
  } finally {
    try {
      if (printers.length) await database`DELETE FROM device_registration WHERE device_id IN ${database(printers.map(p => p.deviceId))}`;
    } finally { await database.end(); }
  }
}
