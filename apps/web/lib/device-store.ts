import { createHash, randomBytes } from "node:crypto";
import postgres from "postgres";

let connection: ReturnType<typeof postgres> | undefined;

export function deviceDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Device authentication requires DATABASE_URL");
  return connection ??= postgres(url, { max: 3 });
}

export function randomSecret() {
  return randomBytes(32).toString("base64url");
}

export function secretHash(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}
