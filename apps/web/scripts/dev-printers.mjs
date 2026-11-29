import { execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parseEnv } from "node:util";
import EmbeddedPostgres from "embedded-postgres";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const directory = join(root, "dist/local-printers");
await mkdir(directory, { recursive: true, mode: 0o700 });
if (!process.env.VERCEL_OIDC_TOKEN) {
  const envFile = join(directory, "development.env");
  execFileSync("vercel", ["env", "pull", envFile, "--environment", "development", "--yes"], { cwd: root, stdio: "inherit" });
  process.env.VERCEL_OIDC_TOKEN = parseEnv(await readFile(envFile, "utf8")).VERCEL_OIDC_TOKEN || "";
}
if (!process.env.VERCEL_OIDC_TOKEN) throw new Error("Link this checkout to its Vercel project and run pnpm dev:printers again");
const passwordFile = join(directory, "database-password");
let password;
try { password = await readFile(passwordFile, "utf8"); } catch (e) {
  if (e.code !== "ENOENT") throw e;
  password = randomBytes(32).toString("hex");
  await writeFile(passwordFile, password, { mode: 0o600, flag: "wx" });
}
const listener = net.createServer().listen(0, "127.0.0.1");
await once(listener, "listening");
const pgPort = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const databaseDir = join(directory, "database");
const db = new EmbeddedPostgres({ databaseDir, port: pgPort, password, persistent: true, authMethod: "scram-sha-256",
  autoRehydrateSymlinks: true, postgresFlags: ["-h","127.0.0.1","-k","/tmp"], onLog: () => {} });
const databaseUrl = `postgres://postgres:${password}@127.0.0.1:${pgPort}/postgres`;
const env = { ...process.env, DATABASE_URL: databaseUrl, DATABASE_URL_UNPOOLED: databaseUrl,
  PRINTSWARM_LOCAL_PRINTER: "1", NODE_ENV: "development", PORT: process.env.PORT || "3417" };
if (process.argv.includes("--household")) {
  env.PRINTSWARM_PROTOTYPE = "0";
  env.PRINTSWARM_MODE = process.env.PRINTSWARM_MODE || "full";
  env.BETTER_AUTH_SECRET ||= createHmac("sha256", password).update("local household auth").digest("hex");
}
delete env.VERCEL;
delete env.VERCEL_ENV;
delete env.PRINTSWARM_AUTH_ONLY_BENCH;
let server;
function stop() { server?.kill("SIGTERM"); }
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
try {
  try { await stat(join(databaseDir, "PG_VERSION")); } catch (e) {
    if (e.code !== "ENOENT") throw e;
    await db.initialise();
  }
  await db.start();
  execFileSync(process.execPath, ["scripts/migrate.mjs"], { env, stdio: "inherit" });
  console.log(`Open http://localhost:${env.PORT}/dev/printers`);
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "localhost", "--port", env.PORT], { env, stdio: "inherit" });
  const [code] = await once(server, "exit");
  process.exitCode = code ?? 0;
} finally { await db.stop(); }
