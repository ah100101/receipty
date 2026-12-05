import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

// Web Push with Node's own crypto. It encrypts each message for one browser (RFC 8291, in one
// aes128gcm record from RFC 8188) and signs the request with the sender's VAPID key (RFC 8292).
// Next's progressive web app guide uses the web-push package for this. Receipty does not, because
// that package's dependencies broke every Vercel build that reused an earlier install: pnpm had
// skipped two of them as optional before, and an incremental install never added them back.

/** The sender's VAPID key pair, in the URL-safe Base64 that `npx web-push generate-vapid-keys` prints. */
export type PushSenderKeys = { publicKey: string; privateKey: string };

/** A browser's push address and keys, as its PushSubscription gives them. */
export type PushDestination = { endpoint: string; p256dh: string; auth: string };

/**
 * Push services accept up to 4096 bytes for the full encrypted body: 86-byte aes128gcm header
 * (21 fixed + 65 uncompressed P-256 key), 1-byte record delimiter (0x02), and 16-byte GCM tag.
 */
export const maximumPushPayloadBytes = 4096 - 86 - 16 - 1;

const allowedPushHostSuffixes = [
  ".push.apple.com",
  ".push.services.mozilla.com",
  ".notify.windows.com",
];
const allowedPushExactHosts = new Set([
  "fcm.googleapis.com",
  "web.push.apple.com",
  "updates.push.services.mozilla.com",
]);

/** Whether an endpoint points to a known public browser Web Push service (prevents SSRF). */
export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2000) return false;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  if (allowedPushExactHosts.has(host)) return true;
  return allowedPushHostSuffixes.some((suffix) => host.endsWith(suffix) && host.length > suffix.length);
}

const base64UrlPattern = /^[A-Za-z0-9_-]+={0,2}$/;

function decodePushKey(value: string): Buffer | null {
  if (!base64UrlPattern.test(value)) return null;
  return Buffer.from(value, "base64url");
}

// One ephemeral key pair is enough to verify that a client-supplied p256dh point lies on P-256.
let curveVerifier: ReturnType<typeof createECDH> | undefined;
function isValidP256PublicKey(key: Buffer): boolean {
  if (key.length !== 65 || key[0] !== 0x04) return false;
  try {
    if (!curveVerifier) {
      curveVerifier = createECDH("prime256v1");
      curveVerifier.generateKeys();
    }
    curveVerifier.computeSecret(key);
    return true;
  } catch {
    return false;
  }
}

const mailtoContactPattern = /^mailto:[^\s@]+@([^\s@.]+\.[^\s@]+)$/i;

/**
 * Whether `contact` is a valid public VAPID `sub` claim: either a `mailto:` address or an `https:`
 * URL on a public domain (never `localhost`, loopback IPs, or `example.com`, which Apple Push rejects).
 */
export function isValidPushContact(contact: string): boolean {
  const trimmed = contact.trim();
  const mailtoMatch = mailtoContactPattern.exec(trimmed);
  if (mailtoMatch) {
    const domain = mailtoMatch[1].toLowerCase();
    return domain !== "localhost" && !domain.endsWith(".localhost") && domain !== "example.com" && !domain.endsWith(".example.com");
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (
    !host.includes(".") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host === "example.com" ||
    host.endsWith(".example.com")
  )
    return false;
  return true;
}

/**
 * Resolves the VAPID `sub` contact: an explicit `VAPID_SUBJECT` (failing fast if invalid), else
 * the deployment's public HTTPS origin when valid, else a safe public fallback for localhost dev.
 */
export function resolvePushContact(
  configuredSubject: string | undefined,
  origin: string | undefined,
  fallback: string,
): string {
  const trimmed = configuredSubject?.trim();
  if (trimmed) {
    if (!isValidPushContact(trimmed))
      throw new Error("VAPID_SUBJECT must be a public https: URL or mailto: address (not localhost or example.com).");
    return trimmed;
  }
  if (origin && isValidPushContact(origin)) return origin;
  return fallback;
}

/** Whether a push subscription has an allowed push service URL and valid on-curve P-256 + 16-byte auth keys. */
export function isValidPushDestination(destination: PushDestination): boolean {
  if (!isAllowedPushEndpoint(destination.endpoint)) return false;
  const p256dh = decodePushKey(destination.p256dh);
  const auth = decodePushKey(destination.auth);
  if (!p256dh || !auth || auth.length !== 16) return false;
  return isValidP256PublicKey(p256dh);
}

/** A push service turned a notification down. 404 and 410 mean the browser no longer takes them. */
export class PushServiceRefusal extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, detail: string) {
    super(`The push service answered ${statusCode}: ${detail}`);
    this.statusCode = statusCode;
  }
}

function derivedKey(inputKeyMaterial: Buffer, salt: Buffer, info: Buffer, lengthBytes: number) {
  return Buffer.from(hkdfSync("sha256", inputKeyMaterial, salt, info, lengthBytes));
}

/** The message, encrypted so only the destination browser can read it. */
export function encryptWebPushPayload(message: string, destination: PushDestination) {
  const messageBytes = Buffer.from(message, "utf8");
  if (messageBytes.length > maximumPushPayloadBytes)
    throw new RangeError(`Web Push payload exceeds ${maximumPushPayloadBytes} bytes (${messageBytes.length} bytes).`);
  const browserPublicKey = Buffer.from(destination.p256dh, "base64url");
  const authSecret = Buffer.from(destination.auth, "base64url");
  // A fresh key pair for each message. Its public half travels in the record header.
  const messageKeys = createECDH("prime256v1");
  const messagePublicKey = messageKeys.generateKeys();
  const sharedSecret = messageKeys.computeSecret(browserPublicKey);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), browserPublicKey, messagePublicKey]);
  const inputKeyMaterial = derivedKey(sharedSecret, authSecret, keyInfo, 32);
  const salt = randomBytes(16);
  const contentKey = derivedKey(inputKeyMaterial, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derivedKey(inputKeyMaterial, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", contentKey, nonce);
  // The byte 2 after the message marks the last record, with no padding.
  const plaintext = Buffer.concat([messageBytes, Buffer.from([2])]);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  // Header: salt, record size, then the length of the message's public key and the key itself.
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(messagePublicKey.length, 20);
  return Buffer.concat([header, messagePublicKey, ciphertext]);
}

/** VAPID's Authorization header: a token for this push service only, signed with the sender's key, valid 12 hours. */
function vapidAuthorization(endpoint: string, keys: PushSenderKeys, contact: string) {
  // The public key is the uncompressed point: the byte 4, then x and y.
  const publicPoint = Buffer.from(keys.publicKey, "base64url");
  const privateKey = createPrivateKey({
    format: "jwk",
    key: {
      kty: "EC",
      crv: "P-256",
      d: keys.privateKey,
      x: publicPoint.subarray(1, 33).toString("base64url"),
      y: publicPoint.subarray(33, 65).toString("base64url"),
    },
  });
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: contact };
  const unsignedToken = `${encode({ typ: "JWT", alg: "ES256" })}.${encode(claims)}`;
  const signature = sign("sha256", Buffer.from(unsignedToken), { key: privateKey, dsaEncoding: "ieee-p1363" });
  return `vapid t=${unsignedToken}.${signature.toString("base64url")}, k=${keys.publicKey}`;
}

/**
 * Sends one message to one browser through its push service. `contact` is an https: or mailto:
 * address where the push service can reach the sender. The push service keeps an undelivered
 * message for `timeToLiveSeconds`.
 */
export async function sendWebPush(
  destination: PushDestination,
  message: string,
  sender: { keys: PushSenderKeys; contact: string },
  timeToLiveSeconds: number,
) {
  if (!isValidPushDestination(destination))
    throw new PushServiceRefusal(410, "Invalid or unsupported push subscription.");
  const response = await fetch(destination.endpoint, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: {
      Authorization: vapidAuthorization(destination.endpoint, sender.keys, sender.contact),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(timeToLiveSeconds),
    },
    body: new Uint8Array(encryptWebPushPayload(message, destination)),
  });
  if (!response.ok) throw new PushServiceRefusal(response.status, await response.text());
}
