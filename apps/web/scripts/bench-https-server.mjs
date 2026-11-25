import { readFileSync } from "node:fs";
import https from "node:https";
import next from "next";

const [keyPath, certPath, address = "127.0.0.1", hostname = address, port = "0"] = process.argv.slice(2);
process.env.PRINTSWARM_AUTH_ONLY_BENCH = "1";
const app = next({ dev: false, hostname });
await app.prepare();
const handleRequest = app.getRequestHandler();
const server = https.createServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, (request, response) => {
  const path = request.url?.split("?")[0];
  if (port !== "0" && ["/api/health", "/api/device/enroll", "/api/device/challenge", "/api/device/session", "/api/device/poll"].includes(path)) {
    response.on("finish", () => console.log(`${request.method} ${path} HTTP ${response.statusCode}`));
  }
  return handleRequest(request, response);
});
server.listen(Number(port), address, () => {
  process.env.PRINTSWARM_SERVICE_ORIGIN = `https://${hostname}:${server.address().port}`;
  process.send(process.env.PRINTSWARM_SERVICE_ORIGIN);
});
process.on("disconnect", () => process.exit());
