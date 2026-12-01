import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { virtualPrintersEnabled } from "../lib/environment.ts";

// Each environment migrates its own database: production's, the one every preview shares, and the development one.
const url = process.env.DATABASE_URL_UNPOOLED;
if (!url)
  throw new Error(
    "Set DATABASE_URL_UNPOOLED to the direct Postgres connection string for migrations. Locally, run `pnpm exec vercel env run -- pnpm db:migrate` to migrate the development database.",
  );

const client = postgres(url, { max: 1 });
try {
  // Serialize builds targeting the same database. Closing this session releases the lock.
  await client`SELECT pg_advisory_lock(hashtextextended('printswarm:drizzle:migrations', 0))`;
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL("../db/migrations/", import.meta.url)),
  });
  if (virtualPrintersEnabled()) await client.unsafe(await readFile(new URL("./virtual-printer.sql", import.meta.url), "utf8"));
  console.log("Printswarm database migrations are up to date.");
} finally {
  await client.end();
}
