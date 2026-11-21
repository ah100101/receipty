// Hosts the production Next.js build on loopback with the test's temporary certificate.
import { readFileSync } from "node:fs";
import https from "node:https";
import next from "next";

const [keyPath, certPath] = process.argv.slice(2);
const app = next({ dev: false, hostname: "127.0.0.1" });
await app.prepare();
const server = https.createServer({ key: readFileSync(keyPath), cert: readFileSync(certPath) }, app.getRequestHandler());
server.listen(0, "127.0.0.1", () => {
  process.env.PRINTSWARM_SERVICE_ORIGIN = `https://127.0.0.1:${server.address().port}`;
  process.send(process.env.PRINTSWARM_SERVICE_ORIGIN);
});
process.on("disconnect", () => process.exit());
