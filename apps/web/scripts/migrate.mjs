import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Each environment migrates its own database: production's, the one every preview shares, and the development one.
const url = process.env.DATABASE_URL_UNPOOLED;
if (!url)
  throw new Error(
    "Set DATABASE_URL_UNPOOLED to the direct Postgres connection string for migrations. Locally, run `pnpm exec vercel env run -- pnpm db:migrate` to migrate the development database.",
  );

const client = postgres(url, { max: 1 });
try {
  // Bound lock/statement waits so a hung build cannot stall migrations indefinitely.
  await client`SET lock_timeout = '30s'`;
  await client`SET statement_timeout = '120s'`;
  // Serialize builds targeting the same database. Closing this session releases the lock.
  await client`SELECT pg_advisory_lock(hashtextextended('receipty:drizzle:migrations', 0))`;
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL("../db/migrations/", import.meta.url)),
  });
  console.log("Receipty database migrations are up to date.");
} finally {
  await client.end();
}
