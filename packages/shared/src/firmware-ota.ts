import { createPublicKey, verify } from "node:crypto";

/** Hardware profile string bound into every signed OTA manifest and firmware binary check. */
export const firmwareProfile = "receipty-s3-8mb";

/** Exact size of each OTA app slot (`app0` / `app1` = 0x330000 = 3,342,336 bytes). */
export const maxFirmwareImageBytes = 0x330000;

export const firmwareVersionPattern = /^v\d+\.\d+(?:\.\d+)?(?:-[a-z0-9]+)?$/;
export const firmwareSha256Pattern = /^[0-9a-f]{64}$/;
export const firmwareSignaturePattern = /^[A-Za-z0-9_-]{10,120}$/;

/**
 * Pinned ECDSA P-256 release-signing public keys (SPKI PEM or base64url SPKI DER).
 * Populated offline by `pnpm firmware init-key` in lockstep with `firmware/src/release_signing_keys.h`.
 */
export const firmwareSigningPublicKeys: readonly string[] = [
  "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAETGmWZFIxZqT7D3BW8OSITI1PmKsN\n01qDkfCITpF4r3puA7wjiUKcUitRwuwiBl2+Q6yvAFhzH5c/uDxfACEEYg==\n-----END PUBLIC KEY-----",
];

export type SignedFirmwareMetadata = {
  version: string;
  build: number;
  bytes: number;
  sha256: string;
  signature: string;
};

export function isValidFirmwareVersion(value: unknown): value is string {
  return typeof value === "string" && value.length <= 32 && firmwareVersionPattern.test(value);
}

export function isValidFirmwareBuild(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

export function isValidFirmwareBytes(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= maxFirmwareImageBytes;
}

/** Canonical newline-delimited payload signed offline with the release P-256 key and verified by server + ESP32. */
export function firmwareOtaSigningMessage(release: Omit<SignedFirmwareMetadata, "signature">): string {
  return [
    "receipty-ota-v1",
    firmwareProfile,
    release.version,
    String(release.build),
    String(release.bytes),
    release.sha256,
  ].join("\n");
}

function parsePinnedP256PublicKey(encodedKey: string) {
  try {
    const key = encodedKey.includes("BEGIN PUBLIC KEY")
      ? createPublicKey({ key: encodedKey, format: "pem", type: "spki" })
      : createPublicKey({ key: Buffer.from(encodedKey, "base64url"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") return null;
    return key;
  } catch {
    return null;
  }
}

/** Verifies an offline ECDSA P-256 SHA-256 release signature against the pinned public keys. */
export function verifyFirmwareReleaseSignature(
  release: SignedFirmwareMetadata,
  pinnedKeys: readonly string[] = firmwareSigningPublicKeys,
): boolean {
  if (
    !isValidFirmwareVersion(release.version) ||
    !isValidFirmwareBuild(release.build) ||
    !isValidFirmwareBytes(release.bytes) ||
    typeof release.sha256 !== "string" ||
    !firmwareSha256Pattern.test(release.sha256) ||
    typeof release.signature !== "string" ||
    !firmwareSignaturePattern.test(release.signature) ||
    !pinnedKeys.length
  ) {
    return false;
  }
  const message = Buffer.from(firmwareOtaSigningMessage(release));
  const signatureBytes = Buffer.from(release.signature, "base64url");
  for (const encodedKey of pinnedKeys) {
    const publicKey = parsePinnedP256PublicKey(encodedKey);
    if (!publicKey) continue;
    try {
      if (verify("sha256", message, publicKey, signatureBytes)) return true;
    } catch {
      // Malformed DER signature; keep checking or fail closed below.
    }
  }
  return false;
}

export function firmwareReleaseBlobPathname(scope: string, version: string): string {
  return `${scope}/firmware/${version}.bin`;
}
