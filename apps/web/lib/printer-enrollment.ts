import { randomUUID, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { deviceRegistration } from "@/db/schema";
import { database } from "@/lib/database";
import { randomSecret, secretHash } from "@/lib/secrets";

// `pnpm flash-printer` admits a new board with the deployment's printer enrollment key. The key
// only lets someone register a board; the board then enrolls with its own key, so replacing the
// enrollment key never affects boards that are already set up.

/** How long a board's one-time grant lasts: long enough to join Wi-Fi at the workbench. */
const grantLifetime = sql`now() + interval '1 hour'`;

/** Whether the request carries this deployment's printer enrollment key. Null when no key is set up. */
export function hasPrinterEnrollmentKey(request: Request): boolean | null {
  const expected = process.env.RECEIPTY_PRINTER_ENROLLMENT_KEY;
  if (!expected) return null;
  const presented = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!presented) return false;
  const [given, wanted] = [Buffer.from(secretHash(presented)), Buffer.from(secretHash(expected))];
  return timingSafeEqual(given, wanted);
}

/** Registers a new board and returns its one-time grant, which the installer writes onto the board. */
export async function registerBoard() {
  const deviceId = randomUUID();
  const grant = randomSecret();
  const [registration] = await database()
    .insert(deviceRegistration)
    .values({ deviceId, grantHash: secretHash(grant), grantExpiresAt: grantLifetime })
    .returning({ grantExpiresAt: deviceRegistration.grantExpiresAt });
  return { deviceId, grant, grantExpiresAt: registration.grantExpiresAt };
}

/** Whether the board has enrolled its own key. Null for an unknown or revoked board. */
export async function boardEnrolled(deviceId: string): Promise<boolean | null> {
  const [registration] = await database()
    .select({ publicKey: deviceRegistration.publicKey, revokedAt: deviceRegistration.revokedAt })
    .from(deviceRegistration)
    .where(eq(deviceRegistration.deviceId, deviceId));
  if (!registration || registration.revokedAt) return null;
  return registration.publicKey !== null;
}
