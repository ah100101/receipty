// Interactive Mac hardware bench. The local service and database live for this session.
import { execFileSync, fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import tls from "node:tls";
import EmbeddedPostgres from "embedded-postgres";
import postgres from "postgres";

process.umask(0o077);
const hostname = execFileSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).trim() + ".local";
const { address } = await lookup(hostname, { family: 4 });
const probe = net.createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const databasePort = probe.address().port;
await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
const directory = await mkdtemp(join(tmpdir(), "printswarm-board-"));
const password = randomBytes(24).toString("hex");
const cluster = new EmbeddedPostgres({
  databaseDir: join(directory, "database"), port: databasePort, password, authMethod: "scram-sha-256",
  autoRehydrateSymlinks: true, postgresFlags: ["-h", "127.0.0.1", "-k", directory],
  onLog: message => { if (/FATAL|PANIC/.test(message)) process.stderr.write(message); },
});
const databaseUrl = `postgres://postgres:${password}@127.0.0.1:${databasePort}/postgres`;
const database = postgres(databaseUrl, { max: 1 });
const env = { ...process.env, DATABASE_URL: databaseUrl, NEXT_TELEMETRY_DISABLED: "1" };
const ca = join(directory, "ca.pem");
const cert = join(directory, "server.pem");
const key = join(directory, "server.key");

function openssl(...args) {
  execFileSync("openssl", args, { cwd: directory, stdio: ["ignore", "ignore", "pipe"] });
}
function admin(...args) {
  return execFileSync(process.execPath, ["scripts/device-admin.ts", ...args], { env, encoding: "utf8" });
}

let server;
try {
  openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "7", "-sha256",
    "-keyout", "ca.key", "-out", ca, "-subj", "/CN=Printswarm local bench CA",
    "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign");
  openssl("req", "-new", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", "server.csr",
    "-subj", `/CN=${hostname}`);
  await writeFile(join(directory, "server.ext"), `basicConstraints=CA:FALSE\nsubjectAltName=DNS:${hostname}\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n`);
  openssl("x509", "-req", "-in", "server.csr", "-CA", ca, "-CAkey", "ca.key", "-CAcreateserial",
    "-days", "7", "-sha256", "-out", cert, "-extfile", "server.ext");
  await cluster.initialise();
  await cluster.start();
  await database.file("db/device-auth.sql");
  server = fork("scripts/bench-https-server.mjs", [key, cert, address, hostname, "8443"],
    { env, stdio: ["ignore", "inherit", "inherit", "ipc"] });
  const origin = await new Promise((resolve, reject) => {
    server.once("message", resolve);
    server.once("exit", code => reject(new Error(`HTTPS startup failed (exit ${code})`)));
    server.once("error", reject);
  });
  tls.setDefaultCACertificates([await readFile(ca, "utf8")]);
  const health = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(10000) });
  if (health.status !== 200 || (await health.json()).service !== "printswarm-web") throw new Error("Unexpected HTTPS health response");
  console.log(`Verified from Mac: ${origin}/api/health\nPublic CA: ${ca}\nCommands: grant, revoke DEVICE_ID, stop`);
  const input = createInterface({ input: process.stdin });
  server.once("exit", () => input.close());
  for await (const line of input) {
    const [command, deviceId] = line.trim().split(/\s+/);
    if (command === "stop") break;
    if (command === "grant") {
      const enrollment = JSON.parse(admin("grant"));
      const file = join(directory, `${enrollment.deviceId}.json`);
      await writeFile(file, JSON.stringify(enrollment), { flag: "wx", mode: 0o600 });
      console.log(`Device ${enrollment.deviceId}, private enrollment file: ${file}`);
    } else if (command === "revoke" && deviceId) {
      admin("revoke", deviceId);
      console.log(`Revoked ${deviceId}`);
    } else {
      console.log("Commands: grant, revoke DEVICE_ID, stop");
    }
  }
  input.close();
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
