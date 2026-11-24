import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";
import EmbeddedPostgres from "embedded-postgres";
import postgres from "postgres";

async function availablePort() {
  const server = net.createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

const port = await availablePort();
const directory = await mkdtemp(join(tmpdir(), "printswarm-auth-"));
const password = randomBytes(24).toString("hex");
const cluster = new EmbeddedPostgres({
  databaseDir: join(directory, "database"), port, password, authMethod: "scram-sha-256",
  autoRehydrateSymlinks: true,
  postgresFlags: ["-h", "127.0.0.1", "-k", directory],
  onLog: message => { if (/FATAL|PANIC/.test(message)) process.stderr.write(message); },
});
const databaseUrl = `postgres://postgres:${password}@127.0.0.1:${port}/postgres`;
const database = postgres(databaseUrl, { max: 1 });
const env = { ...process.env, DATABASE_URL: databaseUrl, DATABASE_URL_UNPOOLED: databaseUrl, NEXT_TELEMETRY_DISABLED: "1" };

function admin(...args) {
  return execFileSync(process.execPath, ["scripts/device-admin.ts", ...args], { env, encoding: "utf8" });
}

function newPrinter() {
  const { deviceId, grant } = JSON.parse(admin("grant"));
  const key = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return { deviceId, grant, privateKey: key.privateKey,
    publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url") };
}

let server;
try {
  process.umask(0o077);
  await cluster.initialise();
  await cluster.start();
  execFileSync(process.execPath, ["scripts/migrate.mjs"], { env, stdio: "inherit" });

  const key = join(directory, "localhost.key");
  const cert = join(directory, "localhost.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1", "-keyout", key, "-out", cert],
    { stdio: ["ignore", "ignore", "pipe"] });
  tls.setDefaultCACertificates([await readFile(cert, "utf8")]);
  server = fork("scripts/bench-https-server.mjs", [key, cert], { env, stdio: ["ignore", "inherit", "inherit", "ipc"] });
  const origin = await new Promise((resolve, reject) => {
    server.once("message", resolve);
    server.once("exit", code => reject(new Error(`HTTPS service exited with code ${code}`)));
    server.once("error", reject);
  });

  function post(route, body, token) {
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${origin}/api/device/${route}`, { method: "POST", headers, body: JSON.stringify(body),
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
    assert.equal(response.status, 200);
    const { challenge } = await response.json();
    return { deviceId, challenge, signature: proof(printer, "session", challenge) };
  }
  async function authenticate(printer) {
    const response = await post("session", await sessionRequest(printer));
    assert.equal(response.status, 200);
    return (await response.json()).token;
  }

  const first = newPrinter();
  const second = newPrinter();
  const expired = newPrinter();
  const firstEnrollment = enrollment(first);
  assert.equal((await post("poll", {})).status, 401);
  const unissuedGrant = enrollment({ ...first, grant: randomBytes(32).toString("base64url") });
  assert.equal((await post("enroll", unissuedGrant)).status, 401);
  await database`UPDATE device_registration SET grant_expires_at = now() WHERE device_id = ${expired.deviceId}`;
  assert.equal((await post("enroll", enrollment(expired))).status, 401);
  const enrollments = await Promise.all([post("enroll", firstEnrollment), post("enroll", firstEnrollment)]);
  assert.deepEqual(enrollments.map(result => result.status).sort(), [204, 401]);
  const reusedKey = { ...second, publicKey: first.publicKey, privateKey: first.privateKey };
  assert.equal((await post("enroll", enrollment(reusedKey))).status, 401);
  assert.equal((await post("enroll", enrollment(second))).status, 204);
  console.log("PASS  Only valid grants enroll devices. Concurrent use succeeds once.");

  const request = await sessionRequest(first);
  assert.equal((await post("session", { ...request, signature: proof({ ...first, privateKey: second.privateKey }, "session", request.challenge) })).status, 401);
  const exchanges = await Promise.all([post("session", request), post("session", request)]);
  assert.deepEqual(exchanges.map(result => result.status).sort(), [200, 401]);
  const firstToken = (await exchanges.find(result => result.ok).json()).token;
  const secondToken = await authenticate(second);
  assert.notEqual(firstToken, secondToken);
  assert.equal((await post("poll", {}, firstToken)).status, 204);
  assert.equal((await post("poll", {}, secondToken)).status, 204);
  console.log("PASS  Two independent printers poll over HTTPS. Each challenge can issue one session.");

  const stale = await sessionRequest(first);
  await database`UPDATE device_registration SET challenge_expires_at = now(), session_expires_at = now()
                 WHERE device_id = ${first.deviceId}`;
  assert.equal((await post("session", stale)).status, 401);
  assert.equal((await post("poll", {}, firstToken)).status, 401);
  const renewed = await authenticate(first);
  assert.equal((await post("poll", {}, renewed)).status, 204);
  console.log("PASS  Expired credentials are rejected. A fresh challenge restores polling.");

  admin("revoke", first.deviceId);
  assert.equal((await post("poll", {}, renewed)).status, 401);
  assert.equal((await post("challenge", { deviceId: first.deviceId })).status, 401);
  assert.equal((await post("poll", {}, secondToken)).status, 204);
  console.log("PASS  Revocation denies the next poll while the other printer continues.");
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  await database.end();
  await cluster.stop();
  await rm(directory, { recursive: true, force: true });
}
