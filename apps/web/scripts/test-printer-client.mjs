import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";

export function createTestPrinterClient(origin, env, bypassSecret, transportOrigin = origin) {
  function admin(...args) {
    return execFileSync(process.execPath, ["scripts/device-admin.ts", ...args], { env, encoding: "utf8" });
  }

  function newPrinter() {
    const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const { deviceId, grant } = JSON.parse(admin("grant"));
    return { deviceId, grant, privateKey: key.privateKey,
      publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url") };
  }

  function post(route, body, token) {
    const headers = { "Content-Type": "application/json" };
    if (bypassSecret) headers["x-vercel-protection-bypass"] = bypassSecret;
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${transportOrigin}/api/device/${route}`, { method: "POST", redirect: "error", headers, body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000) });
  }
  function proof(printer, operation, nonce) {
    const message = ["printswarm-v1", origin, operation, printer.deviceId, nonce].join("\n");
    return sign("sha256", Buffer.from(message), printer.privateKey).toString("base64url");
  }
  function enrollment(printer) {
    const { deviceId, grant, publicKey } = printer;
    return { deviceId, grant, publicKey, signature: proof(printer, "enroll", grant) };
  }
  async function sessionRequest(printer) {
    const { deviceId } = printer;
    const response = await post("challenge", { deviceId });
    assert.equal(response.status, 200, "Expected HTTP 200 for the device challenge");
    const { challenge } = await response.json();
    return { deviceId, challenge, signature: proof(printer, "session", challenge) };
  }
  async function authenticate(printer) {
    const response = await post("session", await sessionRequest(printer));
    assert.equal(response.status, 200);
    return (await response.json()).token;
  }

  return { admin, newPrinter, post, proof, enrollment, sessionRequest, authenticate };
}
