import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { printerScope } from "../lib/printer-environment.ts";

const scope = printerScope();
const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) throw new Error("Set DATABASE_URL_UNPOOLED to the direct Postgres connection string for migrations");

const client = postgres(url, { max: 1 });
try {
  // Serialize builds targeting the same database. Closing this session releases the lock.
  await client`SELECT pg_advisory_lock(hashtextextended('printswarm:drizzle:migrations', 0))`;
  if (scope) {
    await client`CREATE SCHEMA IF NOT EXISTS ${client(scope)}`;
    await client`SELECT set_config('search_path', ${scope}, false)`;
  }
  await migrate(drizzle(client), {
    migrationsSchema: scope,
    migrationsFolder: fileURLToPath(new URL("../db/migrations/", import.meta.url)),
  });
  if (scope) await client.unsafe(await readFile(new URL("./virtual-printer.sql", import.meta.url), "utf8"));
  console.log("Printswarm database migrations are up to date.");
} finally {
  await client.end();
}
