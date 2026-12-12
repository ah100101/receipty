import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { deviceRegistration } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import {
  serviceOrigin,
  verifyOperatorOidcToken,
  type OperatorOidcStatus,
  type VerifyOidcTokenFn,
} from "@/lib/environment";
import { closeOwnershipPeriods } from "@/lib/household/ownership";
import { secretHash } from "@/lib/secrets";

/** A chip ID as the installer reads it from the board, such as `5C:94:05:25:62:1A`. */
export const chipIdPattern = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/;

/** Proof operation name for direct USB-flash enrollment, separated from `/api/device/enroll`. */
export const printerEnrollmentProofOperation = "direct-enroll";

/** Audience claim required on Vercel CLI OIDC tokens enrolling boards against this deployment. */
export function printerEnrollmentAudience(): string {
  return `${serviceOrigin()}/api/printer-enrollments`;
}

/** Verifies the Vercel CLI OIDC token presented by `pnpm flash-printer` for this project and deployment origin. */
export async function authorizePrinterEnrollmentOperator(
  request: Request,
  options?: { projectId?: string; verify?: VerifyOidcTokenFn },
): Promise<OperatorOidcStatus> {
  const projectId = options?.projectId ?? process.env.VERCEL_PROJECT_ID;
  if (!projectId) return "unconfigured";
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? null;
  return verifyOperatorOidcToken(token, printerEnrollmentAudience(), { ...options, projectId });
}

export type DirectEnrollmentResult =
  | { status: "enrolled"; deviceId: string; closedPeriodIds: string[] }
  | { status: "conflict" };

/**
 * Permanently enrolls a board whose ECDSA P-256 keypair was provisioned during USB flashing,
 * retiring any earlier registration for that physical chip in the same transaction.
 * Idempotent when retried with the exact same unrevoked `(deviceId, publicKey, chipId)`.
 */
export async function enrollBoardDirectly(input: {
  deviceId: string;
  chipId: string;
  publicKey: string;
}): Promise<DirectEnrollmentResult> {
  const { deviceId, chipId, publicKey } = input;
  const chipIdHash = secretHash(chipId);
  try {
    const closedPeriodIds = await database().transaction(async (transaction) => {
      await transaction.insert(deviceRegistration).values({
        deviceId,
        grantHash: null,
        grantExpiresAt: sql`now()`,
        publicKey,
        chipIdHash,
      });
      return retireEarlierRegistrations(transaction, deviceId);
    });
    return { status: "enrolled", deviceId, closedPeriodIds };
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof Error && "code" in cause && cause.code === "23505") {
      const [existing] = await database()
        .select({
          deviceId: deviceRegistration.deviceId,
          publicKey: deviceRegistration.publicKey,
          chipIdHash: deviceRegistration.chipIdHash,
          revokedAt: deviceRegistration.revokedAt,
        })
        .from(deviceRegistration)
        .where(eq(deviceRegistration.deviceId, deviceId));
      if (
        existing &&
        !existing.revokedAt &&
        existing.publicKey === publicKey &&
        existing.chipIdHash === chipIdHash
      ) {
        return { status: "enrolled", deviceId, closedPeriodIds: [] };
      }
      return { status: "conflict" };
    }
    throw error;
  }
}

/**
 * Once a reinstalled board is enrolled, its earlier registrations can never sign in again because
 * flashing erased their keys. Revokes them and closes their ownership periods so the old printer
 * leaves its household instead of staying there offline.
 */
export async function retireEarlierRegistrations(transaction: DatabaseTransaction, deviceId: string): Promise<string[]> {
  const [current] = await transaction
    .select({ chipIdHash: deviceRegistration.chipIdHash })
    .from(deviceRegistration)
    .where(eq(deviceRegistration.deviceId, deviceId));
  if (!current?.chipIdHash) return [];
  const retired = await transaction
    .update(deviceRegistration)
    .set({ revokedAt: sql`now()`, grantHash: null, challenge: null, sessionHash: null })
    .where(
      and(
        eq(deviceRegistration.chipIdHash, current.chipIdHash),
        ne(deviceRegistration.deviceId, deviceId),
        isNull(deviceRegistration.revokedAt),
      ),
    )
    .returning({ deviceId: deviceRegistration.deviceId });
  return closeOwnershipPeriods(transaction, retired.map((registration) => registration.deviceId));
}
