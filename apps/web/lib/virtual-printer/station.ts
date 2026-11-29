import { randomUUID, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { deviceDatabase, randomSecret, secretHash } from "../device-store";
import { deviceOrigin, printerScope } from "../printer-environment";
import { queueRequest } from "../queue-request";
import { downloadLikeBoard } from "./download";
import { openSession, pollOnce, type Fault, type DeviceCall, type SaveAttempt } from "./bridge";
import { renderPaper } from "./paper";

function tables() {
  const scope = printerScope();
  if (!scope) throw new Error("Virtual printers are disabled");
  const db = deviceDatabase().$client;
  return { db, printer: db(scope + ".virtual_printer"), registration: db(scope + ".device_registration"),
    attempt: db(scope + ".virtual_print_attempt") };
}
export async function startPrinter(owner: string) {
  const { db, registration, printer } = tables();
  const id = randomUUID(), grant = randomSecret();
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  await db.begin(async tx => {
    await tx`insert into ${registration} (device_id, grant_hash, grant_expires_at)
      values (${id}, ${secretHash(grant)}, now() + interval '10 minutes')`;
    await tx`insert into ${printer} (device_id, owner_hash, private_key, grant_secret)
      values (${id}, ${owner}, ${privateKey.export({ format: "pem", type: "pkcs8" }).toString()}, ${grant})`;
  });
  return id;
}

export async function listPrinters(owner: string) {
  const { db, printer, attempt } = tables();
  const printers = await db`select device_id as id, last_status as status, paper_state from ${printer}
    where owner_hash = ${owner} order by created_at`;
  const receipts = await db`select a.attempt_id::text as id, a.device_id, a.outcome, a.expected_bytes, a.visible, encode(sha256(a.accepted_bytes), 'hex') as sha256, octet_length(a.accepted_bytes) as accepted
    from ${attempt} a join ${printer} p using (device_id) where p.owner_hash = ${owner} order by a.attempt_id desc limit 30`;
  return { printers, receipts };
}

export async function receiptImage(owner: string, attemptId: string) {
  const { db, printer, attempt } = tables();
  const [row] = await db`select accepted_bytes from ${attempt} join ${printer} using (device_id)
    where owner_hash = ${owner} and attempt_id = ${attemptId} and visible`;
  return row ? renderPaper(row.accepted_bytes) : null;
}

export async function changePaperState(owner: string, deviceId: string, state: string) {
  const { db, printer, attempt } = tables();
  return db.begin(async tx => {
    const rows = await tx`update ${printer} set paper_state = ${state} where owner_hash = ${owner}
      and device_id = ${deviceId} and (busy_until is null or busy_until < now()) returning device_id`;
    if (!rows.length) return false;
    if (state === "ready") await tx`update ${attempt} set visible = true where device_id = ${deviceId} and not visible`;
    return true;
  });
}

export async function queueFixture(owner: string, deviceId: string, fixture: string) {
  const { db, printer } = tables();
  const [row] = await db`select device_id from ${printer} where owner_hash = ${owner} and device_id = ${deviceId}`;
  if (!row) return null;
  const file = fixture === "bands" ? join(process.cwd(), "../../firmware/fixtures/raster.escpos") : join(process.cwd(), "fixtures/hosted-qr.escpos");
  const bytes = fixture === "short" || fixture === "expiring"
    ? Buffer.from("\x1b@PRINTSWARM\nHosted queue test\nReceipt 4B444877\n\n\n\n\n\x1dV\x00", "ascii")
    : await readFile(file);
  const result = await queueRequest(deviceId, "", { method: "POST", body: new Uint8Array(bytes),
    headers: { "Content-Type": "application/octet-stream", "Vqs-Retention-Seconds": fixture === "expiring" ? "60" : "604800" } });
  if (![201, 202].includes(result.status)) throw new Error(`Queue publication returned HTTP ${result.status}`);
  return result.status === 202 ? "Queued with deferred delivery" : "Queued";
}

export async function tickPrinter(owner: string, deviceId: string, fault: Fault, claimRequest?: string) {
  const { db, printer, attempt } = tables();
  const cycle = randomUUID();
  const origin = deviceOrigin();
  const bypass = process.env.VERCEL_ENV === "preview" ? process.env.VERCEL_AUTOMATION_BYPASS_SECRET : undefined;
  if (process.env.VERCEL_ENV === "preview" && !bypass) throw new Error("Preview requires the automation bypass");
  const [row] = await db`update ${printer} set cycle_id = ${cycle}, busy_until = now() + interval '120 seconds'
    where device_id = ${deviceId} and owner_hash = ${owner} and (busy_until is null or busy_until < now()) returning *`;
  if (!row) return "Unavailable";
  const call: DeviceCall = (route, body, token) => {
    if (route === "download") return downloadLikeBoard(origin, body!, token!, bypass);
    const headers = new Headers({ "content-type": "application/json" });
    if (bypass) headers.set("x-vercel-protection-bypass", bypass);
    if (token) headers.set("authorization", "Bearer " + token);
    const path = route === "health" ? "/api/health" : "/api/device/" + route;
    return fetch(origin + path, { headers, method: body ? "POST" : "GET", body: JSON.stringify(body),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000) });
  };
  let status = "Bridge cycle interrupted";
  try {
    if (row.paper_state === "disconnected") {
      status = "Printer disconnected";
      return status;
    }
    let token = row.session_token;
    if (!token) {
      token = await openSession(origin, { deviceId, privateKey: row.private_key, grant: row.grant_secret }, call);
      await db`update ${printer} set session_token = ${token}, grant_secret = null where device_id = ${deviceId} and cycle_id = ${cycle}`;
    }
    if (claimRequest) {
      const result = await call("claim", { replacementRequest: claimRequest }, token);
      if (result.status === 204) return status = "Claim slip requested";
      if (result.status === 409) return status = "Printer already claimed";
      if (result.status !== 401) throw new Error("Claim request returned HTTP " + result.status);
      await db`update ${printer} set session_token = null where device_id = ${deviceId} and cycle_id = ${cycle}`;
      return status = "Session expired";
    }
    const save: SaveAttempt = async (job, length, bytes, outcome) => {
      const [saved] = await db`insert into ${attempt} (device_id, job_id, expected_bytes, accepted_bytes, outcome, visible)
        select device_id, ${job}, ${length}, ${bytes}, ${outcome}, (paper_state = 'ready') from ${printer} where device_id = ${deviceId} and cycle_id = ${cycle}
        returning attempt_id`;
      if (!saved) throw new Error("Bridge cycle superseded before acceptance");
      return async final => { await db`update ${attempt} set outcome = ${final} where attempt_id = ${saved.attempt_id}`; };
    };
    status = await pollOnce(token, call, save, fault);
    if (status === "Session expired") await db`update ${printer} set session_token = null where device_id = ${deviceId} and cycle_id = ${cycle}`;
    return status;
  } finally {
    await db`update ${printer} set busy_until = null, cycle_id = null, last_status = ${status} where device_id = ${deviceId} and cycle_id = ${cycle}`;
  }
}
