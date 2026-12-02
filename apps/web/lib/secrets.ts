import { createHash, randomBytes } from "node:crypto";

/** A 43-character URL-safe secret with 256 bits of entropy. */
export function randomSecret() {
  return randomBytes(32).toString("base64url");
}

/** Secrets are stored only as this SHA-256 digest. */
export function secretHash(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}
