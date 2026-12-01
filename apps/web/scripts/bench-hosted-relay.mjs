import { execFileSync } from "node:child_process";
import { lookup } from "node:dns/promises";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { createBenchCertificate } from "./bench-tls.mjs";

process.umask(0o077);
const origin = process.env.PRINTSWARM_BENCH_UPSTREAM_ORIGIN ?? process.env.PRINTSWARM_SERVICE_ORIGIN;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
if (!origin || new URL(origin).protocol !== "https:" || new URL(origin).origin !== origin || !bypass)
  throw new Error("Set PRINTSWARM_SERVICE_ORIGIN to the canonical HTTPS origin and VERCEL_AUTOMATION_BYPASS_SECRET in this shell. See Hosted operator values in docs/workflows.md");
const hostname = execFileSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).trim() + ".local";
const localAddresses = Object.values(networkInterfaces()).flat().filter(n => !n.internal).map(n => n.address);
const address = (await lookup(hostname, { family: 4, all: true })).find(n => localAddresses.includes(n.address))?.address;
if (!address)
  throw new Error("The Mac's Bonjour name must resolve to a local network interface");
const port = 8443;
const directory = await mkdtemp(join(tmpdir(), "printswarm-relay-"));
const paths = new Map([["/api/health", "GET"], ...["enroll", "challenge", "session", "poll", "download", "acknowledge"].map(name => ["/api/device/" + name, "POST"])]);
const dropFirstAcknowledgment = process.argv.includes("--drop-first-ack");
let leaseToDrop;
let acknowledgmentDropped = false;
let server;
try {
  const { key, cert, ca } = await createBenchCertificate(directory, hostname);
  server = createServer({ key: await readFile(key), cert: await readFile(cert) }, async (req, res) => {
    if (req.headers.host !== hostname + ":" + port || paths.get(req.url) !== req.method) {
      res.writeHead(404).end(); return;
    }
    try {
      const headers = { "x-vercel-protection-bypass": bypass };
      let body;
      if (req.method === "POST") {
        if (req.headers["content-type"]?.split(";")[0] !== "application/json") { res.writeHead(415).end(); return; }
        headers["content-type"] = "application/json";
        if (["/api/device/poll", "/api/device/download", "/api/device/acknowledge"].includes(req.url) && req.headers.authorization) headers.authorization = req.headers.authorization;
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 4096) { res.writeHead(413).end(); return; }
          chunks.push(chunk);
        }
        body = Buffer.concat(chunks);
      }
      if (leaseToDrop && req.url === "/api/device/acknowledge") {
        let acknowledgment;
        try { acknowledgment = JSON.parse(body.toString("utf8")); } catch (error) {
          if (!(error instanceof SyntaxError)) throw error;
          res.writeHead(400).end(); return;
        }
        if (acknowledgment?.lease === leaseToDrop) {
          leaseToDrop = undefined;
          acknowledgmentDropped = true;
          console.log(new Date().toISOString(), "Dropped first receipt acknowledgment before forwarding");
          res.destroy(); return;
        }
      }
      const response = await fetch(origin + req.url, { method: req.method, headers, body, redirect: "error", signal: AbortSignal.timeout(10000) });
      const data = Buffer.from(await response.arrayBuffer());
      const responseHeaders = { "cache-control": "no-store", "content-length": data.length };
      if (response.headers.has("content-type")) responseHeaders["content-type"] = response.headers.get("content-type");
      if (response.headers.has("x-printswarm-bytes")) responseHeaders["x-printswarm-bytes"] = response.headers.get("x-printswarm-bytes");
      if (response.headers.has("x-printswarm-lease")) responseHeaders["x-printswarm-lease"] = response.headers.get("x-printswarm-lease");
      if (dropFirstAcknowledgment && !acknowledgmentDropped && !leaseToDrop && req.url === "/api/device/download" && response.status === 200)
        leaseToDrop = response.headers.get("x-printswarm-lease");
      res.writeHead(response.status, responseHeaders).end(data);
      console.log(new Date().toISOString(), req.url, response.status);
    } catch (error) {
      console.error("Relay request failed:", error.code ?? error.name);
      res.writeHead(502).end();
    }
  });
  server.listen(port, address);
  await once(server, "listening");
  console.log("Relay:", "https://" + hostname + ":" + port, "\nPublic CA:", ca);
  await new Promise(resolve => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
} finally {
  if (server?.listening) { server.close(); server.closeAllConnections(); }
  await rm(directory, { recursive: true, force: true });
}
