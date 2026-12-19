import { createHash } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import { and, desc, eq, exists, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { deviceRegistration, firmwareRelease, printJob, printerOwnership } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { blobScope } from "@receipty/shared/deployment";
import {
  firmwareReleaseBlobPathname,
  firmwareSha256Pattern,
  firmwareSignaturePattern,
  firmwareSigningPublicKeys,
  isValidFirmwareBuild,
  isValidFirmwareBytes,
  isValidFirmwareVersion,
  verifyFirmwareReleaseSignature,
  type SignedFirmwareMetadata,
} from "@receipty/shared/firmware-ota";
import { listOperatorPrinters } from "./printer-enrollment";

export type ReportedDeviceFirmware = {
  firmwareVersion: string | null;
  firmwareBuild: number | null;
  failedFirmwareBuild: number | null;
};

/**
 * Strictly validates optional firmware version/build fields sent by v0.6+ boards on `/api/device/session`.
 * Returns `null` if malformed (rejecting unpaired version/build or invalid values).
 * When both `firmwareVersion` and `firmwareBuild` are absent (e.g. a v0.5 board), returns `{ firmwareVersion: null, firmwareBuild: null, ... }`.
 */
export function parseReportedFirmware(body: Record<string, unknown>): ReportedDeviceFirmware | null {
  const rawVersion = body.firmwareVersion;
  const rawBuild = body.firmwareBuild;
  const rawFailed = body.failedFirmwareBuild;

  const hasVersion = rawVersion !== undefined && rawVersion !== null;
  const hasBuild = rawBuild !== undefined && rawBuild !== null;
  if (hasVersion !== hasBuild) return null;

  let firmwareVersion: string | null = null;
  let firmwareBuild: number | null = null;
  if (hasVersion && hasBuild) {
    if (!isValidFirmwareVersion(rawVersion) || !isValidFirmwareBuild(rawBuild)) return null;
    firmwareVersion = rawVersion;
    firmwareBuild = rawBuild;
  }

  let failedFirmwareBuild: number | null = null;
  if (rawFailed !== undefined && rawFailed !== null) {
    if (!isValidFirmwareBuild(rawFailed)) return null;
    failedFirmwareBuild = rawFailed;
  }

  return { firmwareVersion, firmwareBuild, failedFirmwareBuild };
}

/**
 * Records a board's confirmed firmware report during `/api/device/session`:
 * - Explicitly sets `firmwareVersion` & `firmwareBuild` (clearing to `null` if a board was reflashed back to v0.5).
 * - Clears `targetFirmwareVersion` once the board confirms `firmwareBuild >= target.build`.
 * - On a newly reported `failedFirmwareBuild`, records it and auto-pauses the active fleet rollout if it matches.
 */
export async function applyDeviceFirmwareReport(
  transaction: DatabaseTransaction,
  deviceId: string,
  report: ReportedDeviceFirmware,
): Promise<void> {
  const [current] = await transaction
    .select({
      targetFirmwareVersion: deviceRegistration.targetFirmwareVersion,
      lastFailedFirmwareBuild: deviceRegistration.lastFailedFirmwareBuild,
    })
    .from(deviceRegistration)
    .where(eq(deviceRegistration.deviceId, deviceId))
    .for("update");
  if (!current) return;

  let nextTargetVersion = current.targetFirmwareVersion;
  if (nextTargetVersion && report.firmwareBuild !== null) {
    const [targetRelease] = await transaction
      .select({ build: firmwareRelease.build })
      .from(firmwareRelease)
      .where(eq(firmwareRelease.version, nextTargetVersion));
    if (!targetRelease || report.firmwareBuild >= targetRelease.build) {
      nextTargetVersion = null;
    }
  }

  let nextFailedBuild = current.lastFailedFirmwareBuild;
  const isNewFailure =
    report.failedFirmwareBuild !== null && report.failedFirmwareBuild !== current.lastFailedFirmwareBuild;
  if (isNewFailure) {
    nextFailedBuild = report.failedFirmwareBuild;
    await transaction
      .update(firmwareRelease)
      .set({ active: false })
      .where(and(eq(firmwareRelease.active, true), eq(firmwareRelease.build, report.failedFirmwareBuild!)));
    if (nextTargetVersion) {
      const [targetRelease] = await transaction
        .select({ build: firmwareRelease.build })
        .from(firmwareRelease)
        .where(eq(firmwareRelease.version, nextTargetVersion));
      if (targetRelease && targetRelease.build === report.failedFirmwareBuild) {
        nextTargetVersion = null;
      }
    }
  }

  await transaction
    .update(deviceRegistration)
    .set({
      firmwareVersion: report.firmwareVersion,
      firmwareBuild: report.firmwareBuild,
      targetFirmwareVersion: nextTargetVersion,
      lastFailedFirmwareBuild: nextFailedBuild,
    })
    .where(eq(deviceRegistration.deviceId, deviceId));
}

export type EligibleOtaUpdate = SignedFirmwareMetadata & { blobPathname: string };

/** Pure eligibility check shared between poll, download, console status, and unit tests. */
export function selectEligibleOtaRelease<T extends { build: number }>(input: {
  firmwareBuild: number | null;
  lastFailedFirmwareBuild: number | null;
  targetRelease: T | null;
  activeRelease: T | null;
}): T | null {
  if (input.firmwareBuild === null) return null;
  const candidate = input.targetRelease ?? input.activeRelease;
  if (!candidate) return null;
  if (candidate.build <= input.firmwareBuild) return null;
  if (input.lastFailedFirmwareBuild !== null && candidate.build <= input.lastFailedFirmwareBuild) return null;
  return candidate;
}

/**
 * Returns the signed OTA update this board should download next, or null when:
 * - the board is v0.5 (`firmwareBuild IS NULL`) or revoked,
 * - the board has an active print lease or pending claim/invite slip (`document IS NULL`),
 * - no target/active release has a strictly higher build than both `firmwareBuild` and `lastFailedFirmwareBuild`.
 * Works on unclaimed boards (no `printer_ownership` required) and during quiet hours.
 */
export async function findEligibleOtaUpdate(deviceId: string): Promise<EligibleOtaUpdate | null> {
  const [board] = await database()
    .select({
      firmwareBuild: deviceRegistration.firmwareBuild,
      lastFailedFirmwareBuild: deviceRegistration.lastFailedFirmwareBuild,
      targetFirmwareVersion: deviceRegistration.targetFirmwareVersion,
      hasActiveLeaseOrOnboardingSlip: sql<boolean>`${exists(
        database()
          .select({ found: sql`1` })
          .from(printJob)
          .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
          .where(
            and(
              eq(printerOwnership.deviceId, deviceId),
              isNull(printerOwnership.closedAt),
              eq(printJob.state, "pending"),
              or(
                gt(printJob.leaseExpiresAt, sql`now()`),
                and(isNull(printJob.document), gt(printJob.expiresAt, sql`now()`)),
              ),
            ),
          ),
      )}`,
    })
    .from(deviceRegistration)
    .where(and(eq(deviceRegistration.deviceId, deviceId), isNull(deviceRegistration.revokedAt)));
  if (!board || board.firmwareBuild === null || board.hasActiveLeaseOrOnboardingSlip) return null;

  const [targetRows, activeRows] = await Promise.all([
    board.targetFirmwareVersion
      ? database()
          .select({
            version: firmwareRelease.version,
            build: firmwareRelease.build,
            bytes: firmwareRelease.bytes,
            sha256: firmwareRelease.sha256,
            signature: firmwareRelease.signature,
            blobPathname: firmwareRelease.blobPathname,
          })
          .from(firmwareRelease)
          .where(eq(firmwareRelease.version, board.targetFirmwareVersion))
      : Promise.resolve([]),
    database()
      .select({
        version: firmwareRelease.version,
        build: firmwareRelease.build,
        bytes: firmwareRelease.bytes,
        sha256: firmwareRelease.sha256,
        signature: firmwareRelease.signature,
        blobPathname: firmwareRelease.blobPathname,
      })
      .from(firmwareRelease)
      .where(eq(firmwareRelease.active, true))
      .limit(1),
  ]);

  return selectEligibleOtaRelease({
    firmwareBuild: board.firmwareBuild,
    lastFailedFirmwareBuild: board.lastFailedFirmwareBuild,
    targetRelease: targetRows[0] ?? null,
    activeRelease: activeRows[0] ?? null,
  });
}

/** Streams a verified firmware binary from private Vercel Blob for an eligible board. */
export async function streamEligibleFirmwareBinary(
  deviceId: string,
  requestedVersion: string,
): Promise<Response | null> {
  if (!isValidFirmwareVersion(requestedVersion)) return null;
  const eligible = await findEligibleOtaUpdate(deviceId);
  if (!eligible || eligible.version !== requestedVersion) return null;
  const stored = await get(eligible.blobPathname, { access: "private" });
  if (stored?.statusCode !== 200 || stored.blob.size !== eligible.bytes) {
    throw new Error(`Firmware release ${eligible.version} binary is missing or mismatched in Blob storage.`);
  }
  const byteCount = String(eligible.bytes);
  return new Response(stored.stream, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": byteCount,
      "Receipty-Bytes": byteCount,
      "Cache-Control": "no-store, no-transform",
    },
  });
}

export type PublishFirmwareResult =
  | { status: "published"; release: SignedFirmwareMetadata; alreadyPublished: boolean }
  | { status: "unconfigured"; error: string }
  | { status: "invalid"; error: string }
  | { status: "conflict"; error: string };

/** Verifies and uploads a signed firmware release into private Vercel Blob (no TTL) and Postgres. */
export async function publishFirmwareRelease(input: {
  version: string;
  build: number;
  sha256: string;
  signature: string;
  binaryBytes: Buffer;
  pinnedKeys?: readonly string[];
}): Promise<PublishFirmwareResult> {
  const pinnedKeys = input.pinnedKeys ?? firmwareSigningPublicKeys;
  if (!pinnedKeys.length) {
    return {
      status: "unconfigured",
      error: "No release signing public keys are pinned yet. Run `pnpm firmware init-key`, commit the pinned public key, and redeploy.",
    };
  }
  if (!isValidFirmwareVersion(input.version) || !isValidFirmwareBuild(input.build)) {
    return { status: "invalid", error: "Invalid firmware version or positive build number." };
  }
  if (!isValidFirmwareBytes(input.binaryBytes.length)) {
    return { status: "invalid", error: "Firmware binary size must be between 1 byte and 3,342,336 bytes (0x330000)." };
  }
  if (!firmwareSha256Pattern.test(input.sha256) || !firmwareSignaturePattern.test(input.signature)) {
    return { status: "invalid", error: "Invalid firmware SHA-256 digest or signature header." };
  }
  const computedSha256 = createHash("sha256").update(input.binaryBytes).digest("hex");
  if (computedSha256 !== input.sha256) {
    return { status: "invalid", error: "Uploaded firmware binary SHA-256 does not match x-receipty-firmware-sha256." };
  }
  const release: SignedFirmwareMetadata = {
    version: input.version,
    build: input.build,
    bytes: input.binaryBytes.length,
    sha256: input.sha256,
    signature: input.signature,
  };
  if (!verifyFirmwareReleaseSignature(release, pinnedKeys)) {
    return { status: "invalid", error: "Firmware release signature did not verify against any pinned release signing key." };
  }

  const existing = await database()
    .select()
    .from(firmwareRelease)
    .where(or(eq(firmwareRelease.version, release.version), eq(firmwareRelease.build, release.build)));
  if (existing.length) {
    const exact = existing.find(
      (row) =>
        row.version === release.version &&
        row.build === release.build &&
        row.bytes === release.bytes &&
        row.sha256 === release.sha256 &&
        row.signature === release.signature,
    );
    if (exact && existing.length === 1) {
      return { status: "published", release, alreadyPublished: true };
    }
    return {
      status: "conflict",
      error: `Release ${release.version} (build ${release.build}) conflicts with an already-published release.`,
    };
  }

  const blobPathname = firmwareReleaseBlobPathname(blobScope(), release.version);
  await put(blobPathname, input.binaryBytes, {
    access: "private",
    contentType: "application/octet-stream",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
  try {
    await database().insert(firmwareRelease).values({
      version: release.version,
      build: release.build,
      bytes: release.bytes,
      sha256: release.sha256,
      signature: release.signature,
      blobPathname,
      active: false,
    });
  } catch (error) {
    await del(blobPathname).catch(() => undefined);
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof Error && "code" in cause && cause.code === "23505") {
      return {
        status: "conflict",
        error: `Release ${release.version} (build ${release.build}) was published concurrently with conflicting metadata.`,
      };
    }
    throw error;
  }
  return { status: "published", release, alreadyPublished: false };
}

export async function listFirmwareStatus() {
  const [releases, boards] = await Promise.all([
    database()
      .select({
        version: firmwareRelease.version,
        build: firmwareRelease.build,
        bytes: firmwareRelease.bytes,
        sha256: firmwareRelease.sha256,
        active: firmwareRelease.active,
        publishedAt: firmwareRelease.publishedAt,
      })
      .from(firmwareRelease)
      .orderBy(desc(firmwareRelease.build)),
    listOperatorPrinters({ includeRevoked: false }),
  ]);
  const activeVersion = releases.find((release) => release.active)?.version ?? null;
  return {
    pinnedKeyCount: firmwareSigningPublicKeys.length,
    activeVersion,
    releases: releases.map((release) => ({ ...release, publishedAt: release.publishedAt.toISOString() })),
    boards,
  };
}

export type OperatorMutationResult =
  | { ok: true; message: string }
  | { ok: false; status: 400 | 404 | 409; error: string };

export async function setCanaryTarget(input: {
  deviceId: string;
  version: string | null;
}): Promise<OperatorMutationResult> {
  const [board] = await database()
    .select({
      deviceId: deviceRegistration.deviceId,
      firmwareVersion: deviceRegistration.firmwareVersion,
      firmwareBuild: deviceRegistration.firmwareBuild,
      revokedAt: deviceRegistration.revokedAt,
    })
    .from(deviceRegistration)
    .where(eq(deviceRegistration.deviceId, input.deviceId));
  if (!board || board.revokedAt) {
    return { ok: false, status: 404, error: "Board not found or already revoked." };
  }
  if (input.version === null) {
    await database()
      .update(deviceRegistration)
      .set({ targetFirmwareVersion: null })
      .where(eq(deviceRegistration.deviceId, input.deviceId));
    return { ok: true, message: `Cleared canary firmware override on ${input.deviceId}.` };
  }
  if (!isValidFirmwareVersion(input.version)) {
    return { ok: false, status: 400, error: "Invalid firmware version." };
  }
  if (board.firmwareBuild === null) {
    return {
      ok: false,
      status: 409,
      error: "Board is running v0.5 (no OTA client). Upgrade once over USB with `pnpm firmware upgrade-usb` first.",
    };
  }
  const [release] = await database()
    .select({ version: firmwareRelease.version, build: firmwareRelease.build })
    .from(firmwareRelease)
    .where(eq(firmwareRelease.version, input.version));
  if (!release) {
    return { ok: false, status: 404, error: `Firmware release ${input.version} is not published on this deployment.` };
  }
  if (release.build <= board.firmwareBuild) {
    return {
      ok: false,
      status: 409,
      error: `Board is already on ${board.firmwareVersion} (build ${board.firmwareBuild}); canary target must be newer than build ${board.firmwareBuild}.`,
    };
  }
  await database()
    .update(deviceRegistration)
    .set({ targetFirmwareVersion: release.version })
    .where(eq(deviceRegistration.deviceId, input.deviceId));
  return { ok: true, message: `Queued canary ${release.version} (build ${release.build}) for board ${input.deviceId}.` };
}

export async function rolloutFirmwareRelease(input: {
  version: string;
  force?: boolean;
}): Promise<OperatorMutationResult> {
  if (!isValidFirmwareVersion(input.version)) {
    return { ok: false, status: 400, error: "Invalid firmware version." };
  }
  return database().transaction(async (transaction): Promise<OperatorMutationResult> => {
    const [release] = await transaction
      .select({ version: firmwareRelease.version, build: firmwareRelease.build })
      .from(firmwareRelease)
      .where(eq(firmwareRelease.version, input.version));
    if (!release) {
      return { ok: false, status: 404, error: `Firmware release ${input.version} is not published on this deployment.` };
    }
    if (!input.force) {
      const [canary] = await transaction
        .select({ deviceId: deviceRegistration.deviceId })
        .from(deviceRegistration)
        .where(and(isNull(deviceRegistration.revokedAt), gte(deviceRegistration.firmwareBuild, release.build)))
        .limit(1);
      if (!canary) {
        return {
          ok: false,
          status: 409,
          error: `No active board has confirmed ${release.version} (build ${release.build}) yet. Run a canary first or pass --force.`,
        };
      }
    }
    await transaction.update(firmwareRelease).set({ active: false }).where(eq(firmwareRelease.active, true));
    await transaction
      .update(firmwareRelease)
      .set({ active: true })
      .where(eq(firmwareRelease.version, release.version));
    const lowerOrEqualVersions = transaction
      .select({ version: firmwareRelease.version })
      .from(firmwareRelease)
      .where(lte(firmwareRelease.build, release.build));
    await transaction
      .update(deviceRegistration)
      .set({ targetFirmwareVersion: null })
      .where(inArray(deviceRegistration.targetFirmwareVersion, lowerOrEqualVersions));
    return { ok: true, message: `Active fleet rollout set to ${release.version} (build ${release.build}).` };
  });
}

export async function pauseFirmwareRollout(): Promise<OperatorMutationResult> {
  await database().update(firmwareRelease).set({ active: false }).where(eq(firmwareRelease.active, true));
  return { ok: true, message: "Paused fleet firmware rollout (active target cleared)." };
}
