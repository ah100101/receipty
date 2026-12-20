import { randomUUID } from "node:crypto";
import { del, get, put, setTtl } from "@vercel/blob";
import { and, desc, eq, gt, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import sharp from "sharp";
import { media } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { isUuid } from "@/lib/uuid";
import { blobScope } from "@receipty/shared/deployment";
import { printDocumentLimits, type PhotoElement } from "@receipty/shared/print-document";

// Photos and short clips people take, and the photos people choose for themselves and their groups.
// Each file lives in the private Vercel Blob store connected to this environment, under the
// environment's folder, named by its media ID. Production has its own store; previews and
// development share one. Blob deletes a file a day after its 30 days are up, and every read here
// checks the expiry itself, so nothing is served after 30 days. A person's or a group's photo in use
// has no expiry, in the database or in Blob, until it is replaced.

export const mediaLifetimeDays = 30;
/** Agent-printed slip images live as long as the chat history that references them. */
export const agentImageLifetimeDays = 90;
/** Photos arrive already shrunk by the browser, well under the 1 MB limit of a server action. */
export const maximumUploadBytes = 900_000;
/** Pixel count cap on untrusted raster images (4096×4096) to prevent decompression bombs. */
export const maximumImageInputPixels = 16_777_216;
const maximumPhotoSide = 1280;
/** Native thermal-width agent artwork (<= 576 dots wide) keeps full height up to one unframed slip. */
export const maximumNativeAgentImageWidth = 576;
export const maximumNativeAgentImageHeight = 5976;
/** Caps normalized PNG output bytes so a compressed noisy JPEG cannot expand into a multi-ten-MB Blob. */
export const maximumNormalizedAgentImageBytes = 4_000_000;
export const maximumNormalizedAgentUploadTotalBytes = 6_000_000;
/** A full-size original arrives in one request, under Vercel's 4.5 MB limit for a request body. */
export const maximumOriginalBytes = 4_000_000;
export const maximumOriginalSide = 4096;

export class MediaBlobMissingError extends Error {
  constructor(mediaId: string) {
    super(`Media ${mediaId} is missing from Blob storage.`);
    this.name = "MediaBlobMissingError";
  }
}

function mediaPathname(mediaId: string) {
  return `${blobScope()}/media/${mediaId}`;
}

function originalPathname(mediaId: string) {
  return `${blobScope()}/media/originals/${mediaId}`;
}

/** Media still kept: unexpired, or a photo in use as a person's or a group's picture. */
export const mediaKept = or(isNull(media.expiresAt), gt(media.expiresAt, sql`now()`));

/** What a photo is for: `photo` to send or print, `profile` for the person, `group` for one of their groups. */
export type PhotoKind = "photo" | "profile" | "group";
export type PictureKind = Exclude<PhotoKind, "photo">;

export function isPhotoKind(value: unknown): value is PhotoKind {
  return value === "photo" || value === "profile" || value === "group";
}

const allowedPhotoFormats = new Set(["jpeg", "png", "webp", "avif", "heif"]);

async function decodeRasterPhoto(bytes: Buffer, maxSide: number, quality: number): Promise<Buffer | null> {
  try {
    const metadata = await sharp(bytes, { limitInputPixels: maximumImageInputPixels }).metadata();
    if (!metadata.format || !allowedPhotoFormats.has(metadata.format)) return null;
    return await sharp(bytes, { limitInputPixels: maximumImageInputPixels })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality })
      .toBuffer();
  } catch {
    return null;
  }
}

/** Stores a photo as a JPEG without its metadata, such as where it was taken. Returns its ID. */
export async function savePhoto(actor: { userId: string }, upload: Blob, kind: PhotoKind): Promise<string | null> {
  if (!upload.size || upload.size > maximumUploadBytes || !upload.type.startsWith("image/")) return null;
  const jpeg = await decodeRasterPhoto(Buffer.from(await upload.arrayBuffer()), maximumPhotoSide, 82);
  if (!jpeg) return null;
  const mediaId = randomUUID();
  await put(mediaPathname(mediaId), jpeg, {
    access: "private",
    contentType: "image/jpeg",
    addRandomSuffix: false,
    ttlDays: mediaLifetimeDays + 1,
  });
  await database()
    .insert(media)
    .values({
      id: mediaId,
      ownerUserId: actor.userId,
      kind,
      contentType: "image/jpeg",
      byteSize: jpeg.length,
      expiresAt: sql`now() + make_interval(days => ${mediaLifetimeDays})`,
    });
  return mediaId;
}

const allowedAgentImageFormats = new Set(["png", "jpeg", "webp"]);

export type NormalizedAgentImage =
  | { ok: true; png: Buffer; width: number; height: number }
  | { ok: false; reason: string };

export type NormalizeAgentImageOptions = {
  strictPixel?: { maxWidth: number; maxHeight: number };
};

/**
 * Validates and normalizes an image attached to an agent slip into a stripped, white-flattened PNG.
 * Accepts PNG, JPEG, and WebP only (rejects SVG and malformed or oversized images cleanly).
 */
export async function normalizeAgentImage(
  bytes: Buffer,
  options?: NormalizeAgentImageOptions,
): Promise<NormalizedAgentImage> {
  if (!bytes.length) return { ok: false, reason: "The image file is empty." };
  if (bytes.length > printDocumentLimits.maximumAgentImageBytes)
    return {
      ok: false,
      reason: `Each receipt image must be at most ${Math.round(printDocumentLimits.maximumAgentImageBytes / 1_000_000)} MB.`,
    };
  let format: string | undefined;
  let orientedWidth = 0;
  let orientedHeight = 0;
  try {
    const metadata = await sharp(bytes, { limitInputPixels: maximumImageInputPixels }).metadata();
    format = metadata.format;
    const transposed = (metadata.orientation ?? 1) >= 5 && (metadata.orientation ?? 1) <= 8;
    orientedWidth = transposed ? (metadata.height ?? 0) : (metadata.width ?? 0);
    orientedHeight = transposed ? (metadata.width ?? 0) : (metadata.height ?? 0);
  } catch {
    return { ok: false, reason: "The image could not be decoded. Save it as a valid PNG, JPEG, or WebP file." };
  }
  if (format === "svg")
    return { ok: false, reason: "Receipt images must be PNG, JPEG, or WebP files, not SVG. Render it to a PNG file first." };
  if (!format || !allowedAgentImageFormats.has(format))
    return { ok: false, reason: `Unsupported image format (${format ?? "unknown"}). Save it as a PNG, JPEG, or WebP file.` };
  if (options?.strictPixel && orientedWidth > 0 && orientedHeight > 0) {
    if (orientedWidth > options.strictPixel.maxWidth || orientedHeight > options.strictPixel.maxHeight) {
      return {
        ok: false,
        reason:
          `Pixel-mode image is ${orientedWidth}×${orientedHeight} dots, which exceeds the ` +
          `${options.strictPixel.maxWidth}×${options.strictPixel.maxHeight}-dot printable area. ` +
          `Resize it to fit or use rendering: "line-art" or "auto".`,
      };
    }
  }
  const keepTallNative = orientedWidth > 0 && orientedWidth <= maximumNativeAgentImageWidth;
  const maxWidth = keepTallNative ? maximumNativeAgentImageWidth : maximumPhotoSide;
  const maxHeight = keepTallNative ? maximumNativeAgentImageHeight : maximumPhotoSide;
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: maximumImageInputPixels })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({ width: maxWidth, height: maxHeight, fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 9 })
      .toBuffer({ resolveWithObject: true });
    if (data.length > maximumNormalizedAgentImageBytes) {
      return {
        ok: false,
        reason: "This receipt image is too large once decoded for printing. Shrink or simplify it, then try again.",
      };
    }
    return { ok: true, png: data, width: info.width, height: info.height };
  } catch {
    return { ok: false, reason: "The image could not be decoded. Save it as a valid PNG, JPEG, or WebP file." };
  }
}

/** Stores an already-normalized agent slip PNG in private Blob storage for 90 days and records it in Postgres. */
export async function saveNormalizedAgentImage(
  actor: { userId: string },
  normalized: { png: Buffer },
): Promise<string> {
  const mediaId = randomUUID();
  await put(mediaPathname(mediaId), normalized.png, {
    access: "private",
    contentType: "image/png",
    addRandomSuffix: false,
    ttlDays: agentImageLifetimeDays + 1,
  });
  try {
    await database()
      .insert(media)
      .values({
        id: mediaId,
        ownerUserId: actor.userId,
        kind: "agent",
        contentType: "image/png",
        byteSize: normalized.png.length,
        expiresAt: sql`now() + make_interval(days => ${agentImageLifetimeDays})`,
      });
  } catch (error) {
    await del(mediaPathname(mediaId)).catch(() => undefined);
    throw error;
  }
  return mediaId;
}

/** Whether every listed media ID exists, has not expired, belongs to this person, and is printable (`agent` or `photo`). */
export async function ownsAllPrintableMedia(actor: { userId: string }, mediaIds: readonly string[]): Promise<boolean> {
  const uniqueIds = [...new Set(mediaIds)];
  if (!uniqueIds.length) return true;
  const found = await database()
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        inArray(media.id, uniqueIds),
        eq(media.ownerUserId, actor.userId),
        inArray(media.kind, ["agent", "photo"]),
        mediaKept,
      ),
    );
  return found.length === uniqueIds.length;
}

/** Browsers record clips as WebM, or as MP4 on Safari. Neither carries sound here. */
const clipContentTypes = ["video/webm", "video/mp4"];

/** Checks container magic bytes so untrusted uploads cannot store arbitrary content under a video MIME type. */
export function hasValidClipSignature(bytes: Buffer, contentType: string): boolean {
  if (contentType === "video/webm") {
    return bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  }
  if (contentType === "video/mp4") {
    return bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp";
  }
  return false;
}

/** Stores the short silent clip taken around one of the person's photos. Returns its ID. */
export async function saveClip(actor: { userId: string }, photoMediaId: string, upload: Blob): Promise<string | null> {
  const contentType = upload.type.split(";")[0];
  if (!upload.size || upload.size > maximumUploadBytes || !clipContentTypes.includes(contentType)) return null;
  const bytes = Buffer.from(await upload.arrayBuffer());
  if (!hasValidClipSignature(bytes, contentType)) return null;
  if (!(await ownUnexpiredPhoto(actor, { mediaId: photoMediaId, clipMediaId: null }))) return null;
  const [existingClip] = await database()
    .select({ id: media.id })
    .from(media)
    .where(eq(media.clipOfMediaId, photoMediaId));
  if (existingClip) return null;
  const mediaId = randomUUID();
  await put(mediaPathname(mediaId), bytes, { access: "private", contentType, addRandomSuffix: false, ttlDays: mediaLifetimeDays + 1 });
  try {
    await database()
      .insert(media)
      .values({
        id: mediaId,
        ownerUserId: actor.userId,
        kind: "clip",
        clipOfMediaId: photoMediaId,
        contentType,
        byteSize: bytes.length,
        expiresAt: sql`now() + make_interval(days => ${mediaLifetimeDays})`,
      });
  } catch (error) {
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof Error && "code" in cause && cause.code === "23505") {
      await del(mediaPathname(mediaId)).catch(() => undefined);
      return null;
    }
    throw error;
  }
  return mediaId;
}

/**
 * Keeps the full-size original of one of the person's own photos for as long as the photo, as a
 * JPEG without its metadata. False when the photo is not theirs, has expired or already has one.
 */
export async function saveOriginal(actor: { userId: string }, photoMediaId: string, upload: Buffer): Promise<boolean> {
  if (!upload.length || upload.length > maximumOriginalBytes) return false;
  const [photo] = await database()
    .select({ expiresAt: media.expiresAt })
    .from(media)
    .where(
      and(
        eq(media.id, photoMediaId),
        eq(media.ownerUserId, actor.userId),
        eq(media.kind, "photo"),
        isNull(media.originalByteSize),
        gt(media.expiresAt, sql`now()`),
      ),
    );
  if (!photo) return false;
  const jpeg = await decodeRasterPhoto(upload, maximumOriginalSide, 90);
  if (!jpeg) return false;
  await put(originalPathname(photoMediaId), jpeg, {
    access: "private",
    contentType: "image/jpeg",
    addRandomSuffix: false,
    ttlDays: mediaLifetimeDays + 1,
  });
  await database().update(media).set({ originalByteSize: jpeg.length }).where(eq(media.id, photoMediaId));
  return true;
}

/** The full-size originals still kept, among these photos. */
export async function keptOriginals(mediaIds: string[]): Promise<Set<string>> {
  if (!mediaIds.length) return new Set();
  const found = await database()
    .select({ id: media.id })
    .from(media)
    .where(and(inArray(media.id, mediaIds), isNotNull(media.originalByteSize), mediaKept));
  return new Set(found.map((photo) => photo.id));
}

/** A full-size original as a download, for someone the caller has already allowed to see it. */
export async function originalFileResponse(mediaId: string, fileName: string): Promise<Response> {
  const stored = await get(originalPathname(mediaId), { access: "private" });
  if (stored?.statusCode !== 200) throw new Error(`The original of media ${mediaId} is missing from Blob storage.`);
  return new Response(stored.stream, {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(stored.blob.size),
      "Content-Disposition": `inline; filename="${fileName}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

export type PhotoChoice = { mediaId: string; clipMediaId: string | null };

/** The shape of a photo choice from the browser. Whether the person may use it is checked apart. */
export function isPhotoChoice(value: unknown): value is PhotoChoice {
  const choice = value as PhotoChoice | null;
  return isUuid(choice?.mediaId) && (choice.clipMediaId === null || isUuid(choice.clipMediaId));
}

/**
 * A photo on a slip. Its clip, when it has one, plays on screen. With `fullSizeLink`, the slip also
 * prints a code to its page, where the full-size original downloads.
 */
export function photoElement(photo: PhotoChoice, description: string, fullSizeLink = false): PhotoElement {
  return {
    type: "photo",
    mediaId: photo.mediaId,
    description,
    ...(photo.clipMediaId && { clipMediaId: photo.clipMediaId }),
    ...(fullSizeLink && { fullSizeLink }),
  };
}

/**
 * Whether a photo, and the clip with it, were taken by the person and have not expired, for
 * attaching to something they send. Says too whether its full-size original is kept.
 */
export async function ownUnexpiredPhoto(actor: { userId: string }, photo: PhotoChoice): Promise<{ fullSizeKept: boolean } | null> {
  const found = await database()
    .select({ id: media.id, kind: media.kind, clipOfMediaId: media.clipOfMediaId, originalByteSize: media.originalByteSize })
    .from(media)
    .where(
      and(
        inArray(media.id, photo.clipMediaId ? [photo.mediaId, photo.clipMediaId] : [photo.mediaId]),
        eq(media.ownerUserId, actor.userId),
        mediaKept,
      ),
    );
  const still = found.find((item) => item.id === photo.mediaId && item.kind === "photo");
  const clip = found.find((item) => item.id === photo.clipMediaId && item.clipOfMediaId === photo.mediaId);
  return still && (!photo.clipMediaId || clip) ? { fullSizeKept: still.originalByteSize !== null } : null;
}

export type OwnPhoto = { mediaId: string; clipMediaId: string | null; createdAt: Date };

/** The person's photos from the last 30 days, newest first, with the clip of each when there is one. */
export async function listOwnPhotos(actor: { userId: string }): Promise<OwnPhoto[]> {
  const clip = alias(media, "clip");
  return database()
    .select({ mediaId: media.id, clipMediaId: clip.id, createdAt: media.createdAt })
    .from(media)
    .leftJoin(clip, eq(clip.clipOfMediaId, media.id))
    .where(and(eq(media.ownerUserId, actor.userId), eq(media.kind, "photo"), mediaKept))
    .orderBy(desc(media.createdAt))
    .limit(24);
}

/** The bytes of a stored file, for printing. Throws when the file is gone, because a slip cannot leave it out. */
export async function readMediaBytes(mediaId: string): Promise<Buffer> {
  const stored = await get(mediaPathname(mediaId), { access: "private" });
  if (stored?.statusCode !== 200) throw new MediaBlobMissingError(mediaId);
  return Buffer.from(await new Response(stored.stream).arrayBuffer());
}

/** The file as a response, for someone the caller has already allowed to see it. */
export async function mediaFileResponse(mediaId: string): Promise<Response> {
  const stored = await get(mediaPathname(mediaId), { access: "private" });
  if (stored?.statusCode !== 200) throw new MediaBlobMissingError(mediaId);
  return new Response(stored.stream, {
    headers: {
      "Content-Type": stored.blob.contentType,
      "Content-Length": String(stored.blob.size),
      // The file never changes, but who may see it can, so only the viewer's own browser keeps it.
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** Deletes the files for media rows that are already gone, such as an early delete by their owner. */
export async function deleteMediaFiles(mediaIds: string[]) {
  if (mediaIds.length) await del(mediaIds.map(mediaPathname));
}

/** The refusal when lockUploadedPicture finds no upload: it expired before the person saved. */
export const expiredPictureRefusal = { reason: "The photo you chose has expired. Choose it again." };

/**
 * In the caller's transaction, before it saves a reference to the photo: locks the person's own
 * unexpired upload of that kind. False when the photo is not one.
 */
export async function lockUploadedPicture(
  transaction: DatabaseTransaction,
  actor: { userId: string },
  mediaId: string,
  kind: PictureKind,
): Promise<boolean> {
  const [upload] = await transaction
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.id, mediaId), eq(media.ownerUserId, actor.userId), eq(media.kind, kind), gt(media.expiresAt, sql`now()`)))
    .for("update");
  return Boolean(upload);
}

/**
 * Marks the photo kept in Postgres inside the caller's short transaction. Call `clearPictureTtl`
 * after the transaction commits so Blob TTL is only cleared by the transaction winner.
 */
export async function markPictureKept(transaction: DatabaseTransaction, mediaId: string) {
  await transaction.update(media).set({ expiresAt: null }).where(eq(media.id, mediaId));
}

/** Clears Vercel Blob's 31-day expiry on a profile or group photo after the DB commit succeeds. */
export async function clearPictureTtl(mediaId: string) {
  await setTtl(mediaPathname(mediaId), { ttlDays: null });
}
