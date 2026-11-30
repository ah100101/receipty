import { randomUUID, generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { database } from "@/lib/database";
import { ownProtectionBypass, serviceOrigin, virtualPrintersEnabled } from "@/lib/environment";
import { randomSecret, secretHash } from "@/lib/secrets";
import { downloadLikeBoard } from "./download";
import { openSession, pollOnce, type Fault, type DeviceCall, type SaveAttempt } from "./bridge";
import { renderPaper } from "./paper";

// Software printers for development and previews. Each one holds a real device identity and
// talks to the same device routes as the ESP32.

function sqlClient() {
  if (!virtualPrintersEnabled()) throw new Error("Virtual printers are disabled");
  return database().$client;
}

export async function startPrinter(owner: string) {
  const sql = sqlClient();
  const id = randomUUID(), grant = randomSecret();
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  await sql.begin(async tx => {
    await tx`insert into device_registration (device_id, grant_hash, grant_expires_at)
      values (${id}, ${secretHash(grant)}, now() + interval '10 minutes')`;
    await tx`insert into virtual_printer (device_id, owner_hash, private_key, grant_secret)
      values (${id}, ${owner}, ${privateKey.export({ format: "pem", type: "pkcs8" }).toString()}, ${grant})`;
  });
  return id;
}

export async function listPrinters(owner: string) {
  const sql = sqlClient();
  const printers = await sql`select device_id as id, last_status as status, paper_state from virtual_printer
    where owner_hash = ${owner} order by created_at`;
  const receipts = await sql`select a.attempt_id::text as id, a.device_id, a.outcome, a.expected_bytes, a.visible, encode(sha256(a.accepted_bytes), 'hex') as sha256, octet_length(a.accepted_bytes) as accepted
    from virtual_print_attempt a join virtual_printer p using (device_id) where p.owner_hash = ${owner} order by a.attempt_id desc limit 30`;
  return { printers, receipts };
}

export async function receiptImage(owner: string, attemptId: string) {
  const sql = sqlClient();
  const [row] = await sql`select accepted_bytes from virtual_print_attempt join virtual_printer using (device_id)
    where owner_hash = ${owner} and attempt_id = ${attemptId} and visible`;
  return row ? renderPaper(row.accepted_bytes) : null;
}

export async function changePaperState(owner: string, deviceId: string, state: string) {
  const sql = sqlClient();
  return sql.begin(async tx => {
    const rows = await tx`update virtual_printer set paper_state = ${state} where owner_hash = ${owner}
      and device_id = ${deviceId} and (busy_until is null or busy_until < now()) returning device_id`;
    if (!rows.length) return false;
    if (state === "ready") await tx`update virtual_print_attempt set visible = true where device_id = ${deviceId} and not visible`;
    return true;
  });
}

export async function queueFixture(owner: string, deviceId: string, fixture: string) {
  const sql = sqlClient();
  const [row] = await sql`select device_id from virtual_printer where owner_hash = ${owner} and device_id = ${deviceId}`;
  if (!row) return null;
  const file = fixture === "bands" ? join(process.cwd(), "../../firmware/fixtures/raster.escpos") : join(process.cwd(), "fixtures/hosted-qr.escpos");
  const bytes = fixture === "short" || fixture === "expiring"
    ? Buffer.from("\x1b@PRINTSWARM\nHosted queue test\nReceipt 4B444877\n\n\n\n\n\x1dV\x00", "ascii")
    : await readFile(file);
  const secondsUntilExpiry = fixture === "expiring" ? 60 : 7 * 24 * 60 * 60;
  await sql.begin(async tx => {
    // A printer that has not asked for its claim slip yet has no ownership period.
    await tx`insert into printer_ownership (device_id, name)
      select ${deviceId}, ${"Printer " + deviceId.slice(0, 4).toUpperCase()}
      where not exists (select 1 from printer_ownership where device_id = ${deviceId} and closed_at is null)`;
    await tx`insert into print_job (ownership_period_id, escpos_bytes, expires_at)
      select id, ${bytes}, now() + make_interval(secs => ${secondsUntilExpiry})
      from printer_ownership where device_id = ${deviceId} and closed_at is null`;
  });
  return "Queued";
}

/**
 * One cycle of the virtual board. `claimRequest` asks for a claim slip instead of polling, and
 * `resetOwnership` does what holding the board's button for 30 seconds does.
 */
export async function tickPrinter(
  owner: string,
  deviceId: string,
  fault: Fault,
  { claimRequest, resetOwnership = false }: { claimRequest?: string; resetOwnership?: boolean } = {},
) {
  const sql = sqlClient();
  const cycle = randomUUID();
  const origin = serviceOrigin();
  const protectionBypass = ownProtectionBypass();
  const [row] = await sql`update virtual_printer set cycle_id = ${cycle}, busy_until = now() + interval '120 seconds'
    where device_id = ${deviceId} and owner_hash = ${owner} and (busy_until is null or busy_until < now()) returning *`;
  if (!row) return "Unavailable";
  const call: DeviceCall = (route, body, token) => {
    if (route === "download") return downloadLikeBoard(origin, body!, token!, protectionBypass);
    const headers = new Headers({ "content-type": "application/json" });
    if (protectionBypass) headers.set("x-vercel-protection-bypass", protectionBypass);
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
      await sql`update virtual_printer set session_token = ${token}, grant_secret = null where device_id = ${deviceId} and cycle_id = ${cycle}`;
    }
    if (resetOwnership) {
      const reset = await call("ownership-reset", {}, token);
      if (reset.status === 401) {
        await sql`update virtual_printer set session_token = null where device_id = ${deviceId} and cycle_id = ${cycle}`;
        return status = "Session expired";
      }
      if (reset.status !== 204) throw new Error("Ownership reset returned HTTP " + reset.status);
      // Like the board, ask for the next household's claim slip straight away.
      const claim = await call("claim", { replacementRequest: randomUUID() }, token);
      if (claim.status !== 204) throw new Error("Claim after an ownership reset returned HTTP " + claim.status);
      return status = "Ownership reset. Claim slip requested";
    }
    if (claimRequest) {
      const result = await call("claim", { replacementRequest: claimRequest }, token);
      if (result.status === 204) return status = "Claim slip requested";
      if (result.status === 409) return status = "Printer already claimed";
      if (result.status !== 401) throw new Error("Claim request returned HTTP " + result.status);
      await sql`update virtual_printer set session_token = null where device_id = ${deviceId} and cycle_id = ${cycle}`;
      return status = "Session expired";
    }
    const save: SaveAttempt = async (job, length, bytes, outcome) => {
      const [saved] = await sql`insert into virtual_print_attempt (device_id, job_id, expected_bytes, accepted_bytes, outcome, visible)
        select device_id, ${job}, ${length}, ${bytes}, ${outcome}, (paper_state = 'ready') from virtual_printer where device_id = ${deviceId} and cycle_id = ${cycle}
        returning attempt_id`;
      if (!saved) throw new Error("Bridge cycle superseded before acceptance");
      return async final => { await sql`update virtual_print_attempt set outcome = ${final} where attempt_id = ${saved.attempt_id}`; };
    };
    status = await pollOnce(token, call, save, fault);
    if (status === "Session expired") await sql`update virtual_printer set session_token = null where device_id = ${deviceId} and cycle_id = ${cycle}`;
    return status;
  } finally {
    await sql`update virtual_printer set busy_until = null, cycle_id = null, last_status = ${status} where device_id = ${deviceId} and cycle_id = ${cycle}`;
  }
}
