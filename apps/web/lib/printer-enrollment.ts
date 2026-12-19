import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { deviceRegistration, printerMember, printerOwnership } from "../db/schema.ts";
import { database, type DatabaseTransaction } from "./database.ts";
import {
  serviceOrigin,
  verifyOperatorOidcToken,
  type OperatorOidcStatus,
  type VerifyOidcTokenFn,
} from "./environment.ts";
import { closeOwnershipPeriods } from "./household/ownership.ts";
import { secretHash } from "./secrets.ts";

/** A chip ID as the installer reads it from the board, such as `5C:94:05:25:62:1A`. */
export const chipIdPattern = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/;

/** Proof operation name for direct USB-flash enrollment, separated from `/api/device/enroll`. */
export const printerEnrollmentProofOperation = "direct-enroll";

/** Audience claim required on Vercel CLI OIDC tokens enrolling boards against this deployment. */
export function printerEnrollmentAudience(): string {
  return `${serviceOrigin()}/api/printer-enrollments`;
}

/** Audience claim required on Vercel CLI OIDC tokens calling operator inventory/revocation/firmware routes. */
export function operatorApiAudience(): string {
  return `${serviceOrigin()}/api/operator`;
}

async function authorizeOperatorAudience(
  request: Request,
  getAudience: () => string,
  options?: { projectId?: string; verify?: VerifyOidcTokenFn },
): Promise<OperatorOidcStatus> {
  const projectId = options?.projectId ?? process.env.VERCEL_PROJECT_ID;
  if (!projectId) return "unconfigured";
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? null;
  return verifyOperatorOidcToken(token, getAudience(), { ...options, projectId });
}

/** Verifies the Vercel CLI OIDC token presented by `pnpm flash-printer` for this project and deployment origin. */
export function authorizePrinterEnrollmentOperator(
  request: Request,
  options?: { projectId?: string; verify?: VerifyOidcTokenFn },
): Promise<OperatorOidcStatus> {
  return authorizeOperatorAudience(request, printerEnrollmentAudience, options);
}

/** Verifies the Vercel CLI OIDC token presented by `pnpm printers` and `pnpm firmware`. */
export function authorizeOperator(
  request: Request,
  options?: { projectId?: string; verify?: VerifyOidcTokenFn },
): Promise<OperatorOidcStatus> {
  return authorizeOperatorAudience(request, operatorApiAudience, options);
}

export function operatorAuthErrorResponse(status: "unconfigured" | "invalid"): Response {
  const headers = { "cache-control": "no-store" };
  if (status === "unconfigured") {
    return Response.json(
      { error: "Enable Vercel System Environment Variables (VERCEL_PROJECT_ID) on this project and redeploy." },
      { status: 503, headers },
    );
  }
  return Response.json(
    { error: "Vercel project authentication failed. Run pnpm exec vercel login and try again." },
    { status: 401, headers },
  );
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

export type RevokeDeviceResult =
  | { found: false }
  | { found: true; alreadyRevoked: boolean; closedPeriodIds: string[] };

/**
 * Revokes a registered board, clears its active credentials, closes any open ownership periods,
 * and cancels pending print jobs. Preserves the original `revoked_at` timestamp if already revoked.
 */
export async function revokeDeviceRegistration(deviceId: string): Promise<RevokeDeviceResult> {
  return database().transaction(async (transaction) => {
    const [existing] = await transaction
      .select({ deviceId: deviceRegistration.deviceId, revokedAt: deviceRegistration.revokedAt })
      .from(deviceRegistration)
      .where(eq(deviceRegistration.deviceId, deviceId))
      .for("update");
    if (!existing) return { found: false };
    await transaction
      .update(deviceRegistration)
      .set({
        revokedAt: sql`coalesce(${deviceRegistration.revokedAt}, now())`,
        grantHash: null,
        challenge: null,
        sessionHash: null,
      })
      .where(eq(deviceRegistration.deviceId, deviceId));
    const closedPeriodIds = await closeOwnershipPeriods(transaction, [deviceId]);
    return { found: true, alreadyRevoked: existing.revokedAt !== null, closedPeriodIds };
  });
}

export type BoardInventoryStatus = "never_connected" | "awaiting_claim" | "claimed" | "revoked";

export function classifyBoardStatus(input: {
  revokedAt: Date | null;
  lastSeenAt: Date | null;
  firstMember: string | null;
}): BoardInventoryStatus {
  if (input.revokedAt) return "revoked";
  if (input.firstMember) return "claimed";
  if (input.lastSeenAt) return "awaiting_claim";
  return "never_connected";
}

export type OperatorPrinterSummary = {
  deviceId: string;
  status: BoardInventoryStatus;
  printerName: string | null;
  memberCount: number;
  lastSeenAt: string | null;
  revokedAt: string | null;
  firmwareVersion: string | null;
  firmwareBuild: number | null;
  targetFirmwareVersion: string | null;
  lastFailedFirmwareBuild: number | null;
};

/** Lists registered boards with their active ownership state for `pnpm printers`. */
export async function listOperatorPrinters(options: { includeRevoked?: boolean } = {}): Promise<OperatorPrinterSummary[]> {
  const boards = await database()
    .select({
      deviceId: deviceRegistration.deviceId,
      lastSeenAt: deviceRegistration.lastSeenAt,
      revokedAt: deviceRegistration.revokedAt,
      firmwareVersion: deviceRegistration.firmwareVersion,
      firmwareBuild: deviceRegistration.firmwareBuild,
      targetFirmwareVersion: deviceRegistration.targetFirmwareVersion,
      lastFailedFirmwareBuild: deviceRegistration.lastFailedFirmwareBuild,
    })
    .from(deviceRegistration)
    .where(options.includeRevoked ? undefined : isNull(deviceRegistration.revokedAt))
    .orderBy(desc(deviceRegistration.lastSeenAt), deviceRegistration.deviceId);
  if (!boards.length) return [];

  const deviceIds = boards.map((board) => board.deviceId);
  const periods = await database()
    .select({
      id: printerOwnership.id,
      deviceId: printerOwnership.deviceId,
      name: printerOwnership.name,
      firstMember: printerOwnership.firstMember,
      closedAt: printerOwnership.closedAt,
      memberCount: sql<number>`(SELECT count(*) FROM ${printerMember} WHERE ${printerMember.periodId} = ${printerOwnership.id})`.mapWith(Number),
    })
    .from(printerOwnership)
    .where(inArray(printerOwnership.deviceId, deviceIds))
    .orderBy(desc(printerOwnership.closedAt));

  const openByDevice = new Map<string, (typeof periods)[number]>();
  const latestByDevice = new Map<string, (typeof periods)[number]>();
  for (const period of periods) {
    if (!latestByDevice.has(period.deviceId)) latestByDevice.set(period.deviceId, period);
    if (!period.closedAt && !openByDevice.has(period.deviceId)) openByDevice.set(period.deviceId, period);
  }

  return boards.map((board) => {
    const openPeriod = openByDevice.get(board.deviceId) ?? null;
    const displayPeriod = openPeriod ?? latestByDevice.get(board.deviceId) ?? null;
    return {
      deviceId: board.deviceId,
      status: classifyBoardStatus({
        revokedAt: board.revokedAt,
        lastSeenAt: board.lastSeenAt,
        firstMember: openPeriod?.firstMember ?? null,
      }),
      printerName: displayPeriod?.name ?? null,
      memberCount: openPeriod?.memberCount ?? 0,
      lastSeenAt: board.lastSeenAt ? board.lastSeenAt.toISOString() : null,
      revokedAt: board.revokedAt ? board.revokedAt.toISOString() : null,
      firmwareVersion: board.firmwareVersion,
      firmwareBuild: board.firmwareBuild,
      targetFirmwareVersion: board.targetFirmwareVersion,
      lastFailedFirmwareBuild: board.lastFailedFirmwareBuild,
    };
  });
}
