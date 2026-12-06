import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, isNull, sql } from "drizzle-orm";
import { printJob, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { openOwnershipPeriod } from "@/lib/household/ownership";
import { ownDeploymentHeaders, serviceOrigin, virtualPrintersEnabled } from "@/lib/environment";
import { randomSecret, secretHash } from "@/lib/secrets";
import { downloadLikeBoard } from "./download";
import { openSession, pollOnce, type Fault, type DeviceCall, type SaveAttempt } from "./bridge";
import { renderPaper } from "./paper";

// Software printers for development and previews. Each one holds a real device identity and talks
// to the same public device routes as the ESP32. The browser tab is the printer's memory: it keeps
// the identity and paper state and sends them with every request, so the server stores nothing.

export const paperStates = ["ready", "empty", "open", "disconnected"] as const;
export type PaperState = (typeof paperStates)[number];

/** Everything one virtual printer remembers between cycles. */
export type VirtualPrinter = {
  deviceId: string;
  privateKey: string;
  grant: string | null;
  sessionToken: string | null;
  paperState: PaperState;
};

/** A slip the printer accepted in one cycle, with its paper image when the bytes could be drawn. */
export type AcceptedReceipt = {
  jobId: string;
  expectedBytes: number;
  acceptedBytes: number;
  sha256: string;
  outcome: string;
  visible: boolean;
  paper: { png: string; cuts: number[] } | { error: string };
};

function requireVirtualPrinters() {
  if (!virtualPrintersEnabled()) throw new Error("Virtual printers are disabled");
}

/** Registers a new device with a ten-minute enrollment grant, as the operator CLI does for a board. */
export async function startPrinter(): Promise<VirtualPrinter> {
  requireVirtualPrinters();
  const deviceId = randomUUID();
  const grant = randomSecret();
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  await database().$client`insert into device_registration (device_id, grant_hash, grant_expires_at)
    values (${deviceId}, ${secretHash(grant)}, now() + interval '10 minutes')`;
  return {
    deviceId,
    privateKey: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
    grant,
    sessionToken: null,
    paperState: "ready",
  };
}

/** Whether the posted identity is the one registered for this device: its enrolled key, or its unused grant. */
async function holdsRegisteredIdentity(printer: VirtualPrinter): Promise<boolean> {
  const [registration] = await database().$client`select public_key, grant_hash from device_registration
    where device_id = ${printer.deviceId} and revoked_at is null`;
  if (!registration) return false;
  if (registration.public_key) {
    let publicKey: string;
    try {
      publicKey = createPublicKey(createPrivateKey(printer.privateKey)).export({ format: "der", type: "spki" }).toString("base64url");
    } catch {
      return false;
    }
    return publicKey === registration.public_key;
  }
  return printer.grant !== null && registration.grant_hash === secretHash(printer.grant);
}

/** Queues one reference slip straight into the printer's queue, as a test of delivery. Null when the posted identity is not this device's. */
export async function queueFixture(printer: VirtualPrinter, fixture: "bands" | "qr" | "short" | "expiring") {
  requireVirtualPrinters();
  if (!(await holdsRegisteredIdentity(printer))) return null;
  const { deviceId } = printer;
  const file = fixture === "bands" ? join(process.cwd(), "../../firmware/fixtures/raster.escpos") : join(process.cwd(), "fixtures/hosted-qr.escpos");
  const bytes = fixture === "short" || fixture === "expiring"
    ? Buffer.from("\x1b@RECEIPTY\nHosted queue test\nReceipt 4B444877\n\n\n\n\n\x1dV\x00", "ascii")
    : await readFile(file);
  const secondsUntilExpiry = fixture === "expiring" ? 60 : 7 * 24 * 60 * 60;
  await database().transaction(async (transaction) => {
    const [current] = await transaction
      .select({ id: printerOwnership.id })
      .from(printerOwnership)
      .where(and(eq(printerOwnership.deviceId, deviceId), isNull(printerOwnership.closedAt)));
    // A printer that has not asked for its claim slip yet has no ownership period.
    const ownership = current ?? (await openOwnershipPeriod(transaction, deviceId));
    await transaction.insert(printJob).values({
      ownershipPeriodId: ownership.id,
      escposBytes: bytes,
      expiresAt: sql`now() + make_interval(secs => ${secondsUntilExpiry})`,
    });
  });
  return "Queued";
}

async function drawPaper(bytes: Buffer): Promise<AcceptedReceipt["paper"]> {
  try {
    const paper = await renderPaper(bytes);
    return { png: paper.png.toString("base64"), cuts: paper.cuts };
  } catch (error) {
    if (error instanceof Error && /^(Unsupported ESC\/POS|Incomplete raster|Invalid raster|Receipt preview exceeds)/.test(error.message))
      return { error: error.message };
    throw error;
  }
}

/**
 * One cycle of the virtual board, from the state the browser sent. `claimRequest` asks for a claim
 * slip instead of polling, and `resetOwnership` does what holding the board's button for 30 seconds does.
 * Returns the printer's new state, what happened, and any slip it accepted.
 */
export async function runPrinterCycle(
  printer: VirtualPrinter,
  fault: Fault,
  { claimRequest, resetOwnership = false }: { claimRequest?: string; resetOwnership?: boolean } = {},
): Promise<{ printer: VirtualPrinter; status: string; receipts: AcceptedReceipt[] }> {
  requireVirtualPrinters();
  const origin = serviceOrigin();
  const accessHeaders = await ownDeploymentHeaders();
  const call: DeviceCall = (route, body, token) => {
    if (route === "download") return downloadLikeBoard(origin, body!, token!, accessHeaders);
    const headers = new Headers({ "content-type": "application/json", ...accessHeaders });
    if (token) headers.set("authorization", "Bearer " + token);
    const path = route === "health" ? "/api/health" : "/api/device/" + route;
    return fetch(origin + path, { headers, method: body ? "POST" : "GET", body: JSON.stringify(body),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000) });
  };
  const next: VirtualPrinter = { ...printer };
  const accepted: { receipt: Omit<AcceptedReceipt, "paper">; bytes: Buffer }[] = [];
  const finish = async (status: string) => ({
    printer: next,
    status,
    receipts: await Promise.all(accepted.map(async ({ receipt, bytes }) => ({ ...receipt, paper: await drawPaper(bytes) }))),
  });

  if (printer.paperState === "disconnected") return finish("Printer disconnected");
  if (!next.sessionToken) {
    next.sessionToken = await openSession(origin, { deviceId: printer.deviceId, privateKey: printer.privateKey, grant: printer.grant }, call);
    next.grant = null;
  }
  const token = next.sessionToken;
  if (resetOwnership) {
    const reset = await call("ownership-reset", {}, token);
    if (reset.status === 401) {
      next.sessionToken = null;
      return finish("Session expired");
    }
    if (reset.status !== 204) throw new Error("Ownership reset returned HTTP " + reset.status);
    // Like the board, ask for the next household's claim slip straight away.
    const claim = await call("claim", { replacementRequest: randomUUID() }, token);
    if (claim.status !== 204) throw new Error("Claim after an ownership reset returned HTTP " + claim.status);
    return finish("Ownership reset. Claim receipt requested");
  }
  if (claimRequest) {
    const result = await call("claim", { replacementRequest: claimRequest }, token);
    if (result.status === 204) return finish("Claim receipt requested");
    if (result.status === 409) return finish("Printer already claimed");
    if (result.status !== 401) throw new Error("Claim request returned HTTP " + result.status);
    next.sessionToken = null;
    return finish("Session expired");
  }
  const save: SaveAttempt = async (jobId, expectedBytes, bytes, outcome) => {
    const receipt = {
      jobId,
      expectedBytes,
      acceptedBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      outcome,
      // A slip accepted with the lid open or the paper out waits inside the printer until it is ready.
      visible: printer.paperState === "ready",
    };
    accepted.push({ receipt, bytes });
    return async (finalOutcome) => {
      receipt.outcome = finalOutcome;
    };
  };
  const status = await pollOnce(token, call, save, fault);
  if (status === "Session expired") next.sessionToken = null;
  return finish(status);
}
