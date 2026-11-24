import { createHash, randomBytes } from "node:crypto";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

function connect(url: string) {
  return drizzle(postgres(url, { max: 3 }));
}

let connection: ReturnType<typeof connect> | undefined;

export function deviceDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Device authentication requires DATABASE_URL");
  return connection ??= connect(url);
}

export function randomSecret() {
  return randomBytes(32).toString("base64url");
}

export function secretHash(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}
