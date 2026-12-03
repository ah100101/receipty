import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { hasRandomSecretShape } from "../random-secret-shape.ts";
import { downloadLength, acceptTransfer } from "./transfer.ts";

export type Fault = "normal" | "disconnect" | "drop-request" | "drop-response";
export type BridgeIdentity = { deviceId: string, privateKey: string, grant: string | null };
export type DeviceCall = (route: string, body?: object, token?: string) => Promise<Response>;

function expectStatus(response: Response, status: number, step: string) {
  if (response.status !== status) throw new Error(`${step} returned HTTP ${response.status}`);
}
async function readSecret(response: Response, field: string) {
  expectStatus(response, 200, field);
  const value = (await response.json())[field];
  if (!hasRandomSecretShape(value)) throw new Error(`Invalid device ${field}`);
  return value;
}
export async function openSession(origin: string, printer: BridgeIdentity, call: DeviceCall) {
  expectStatus(await call("health"), 200, "Health check");
  const { deviceId } = printer;
  const privateKey = createPrivateKey(printer.privateKey);
  function proof(operation: string, nonce: string) {
    return sign("sha256", Buffer.from(["receipty-v1", origin, operation, deviceId, nonce].join("\n")), privateKey).toString("base64url");
  }
  let challengeReply = await call("challenge", { deviceId });
  if (challengeReply.status === 401 && printer.grant) {
    const publicKey = createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64url");
    expectStatus(await call("enroll", { deviceId, grant: printer.grant, publicKey, signature: proof("enroll", printer.grant) }), 204, "Enrollment");
    challengeReply = await call("challenge", { deviceId });
  }
  const challenge = await readSecret(challengeReply, "challenge");
  return readSecret(await call("session", { deviceId, challenge, signature: proof("session", challenge) }), "token");
}

export type SaveAttempt = (job: string, length: number, bytes: Buffer, outcome: string) => Promise<(outcome: string) => Promise<void>>;
export async function pollOnce(token: string, call: DeviceCall, save: SaveAttempt, fault: Fault) {
  const poll = await call("poll", {}, token);
  if (poll.status === 401) return "Session expired";
  if (poll.status === 204) return "Queue empty";
  expectStatus(poll, 200, "Poll");
  const { jobId } = await poll.json();
  if (typeof jobId !== "string" || !jobId.length || jobId.length > 2048) throw new Error("Invalid job ID");
  const response = await call("download", { jobId }, token);
  if (response.status === 401) return "Session expired";
  expectStatus(response, 200, "Download");
  let length;
  try { length = downloadLength(response.headers); } catch (error) {
    await response.body?.cancel();
    throw error;
  }
  if (!response.body) throw new Error("Download has no body");
  const result = await acceptTransfer(response.body, length, fault === "disconnect" ? 14336 : Infinity);
  const finish = await save(jobId, length, result.bytes, result.error || "Accepted by printer");
  if (!result.complete) return "Transfer interrupted";
  if (fault === "drop-request") {
    await finish("Acknowledgment request dropped");
    return "Acknowledgment request dropped";
  }
  const ack = await call("acknowledge", { lease: response.headers.get("receipty-lease") }, token);
  if (fault === "drop-response") {
    expectStatus(ack, 204, "Acknowledgment");
    await finish("Acknowledgment response lost");
    return "Acknowledgment response lost";
  }
  await finish(`Acknowledgment HTTP ${ack.status}`);
  if (ack.status === 401) return "Session expired";
  expectStatus(ack, 204, "Acknowledgment");
  return "Delivered";
}
