import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

function connect(url: string) {
  return drizzle(postgres(url, { max: 3 }));
}

let connection: ReturnType<typeof connect> | undefined;

/** The one database connection for the service. */
export function database() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_URL to the Postgres connection string");
  return (connection ??= connect(url));
}

export type DatabaseTransaction = Parameters<Parameters<ReturnType<typeof database>["transaction"]>[0]>[0];
