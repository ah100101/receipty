import { randomUUID } from "node:crypto";
import { del, get, put, setTtl } from "@vercel/blob";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import sharp from "sharp";
import { media } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { isUuid } from "@/lib/household/store";
import type { PrintElement } from "@/lib/print/document";

// Photos and short clips people take, and the photos people choose for themselves and their groups.
// Each file lives in the private Vercel Blob store connected to this environment, under the
// environment's folder, named by its media ID. Production has its own store; previews and
// development share one. Blob deletes a file a day after its 30 days are up, and every read here
// checks the expiry itself, so nothing is served after 30 days. A person's or a group's photo in use
// has no expiry, in the database or in Blob, until it is replaced.

export const mediaLifetimeDays = 30;
/** Photos arrive already shrunk by the browser, well under the 1 MB limit of a server action. */
export const maximumUploadBytes = 900_000;
const maximumPhotoSide = 1280;

function mediaPathname(mediaId: string) {
  return `${process.env.VERCEL_ENV ?? "development"}/media/${mediaId}`;
}

/** Media still kept: unexpired, or a photo in use as a person's or a group's picture. */
export const mediaKept = or(isNull(media.expiresAt), gt(media.expiresAt, sql`now()`));

/** What a photo is for: `photo` to send or print, `profile` for the person, `group` for one of their groups. */
export type PhotoKind = "photo" | "profile" | "group";
export type PictureKind = Exclude<PhotoKind, "photo">;

export function isPhotoKind(value: unknown): value is PhotoKind {
  return value === "photo" || value === "profile" || value === "group";
}

/** Stores a photo as a JPEG without its metadata, such as where it was taken. Returns its ID. */
export async function savePhoto(actor: { userId: string }, upload: Blob, kind: PhotoKind): Promise<string | null> {
  if (!upload.size || upload.size > maximumUploadBytes || !upload.type.startsWith("image/")) return null;
  const jpeg = await sharp(Buffer.from(await upload.arrayBuffer()))
    .rotate()
    .resize({ width: maximumPhotoSide, height: maximumPhotoSide, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();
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

/** Browsers record clips as WebM, or as MP4 on Safari. Neither carries sound here. */
const clipContentTypes = ["video/webm", "video/mp4"];

/** Stores the short silent clip taken around one of the person's photos. Returns its ID. */
export async function saveClip(actor: { userId: string }, photoMediaId: string, upload: Blob): Promise<string | null> {
  const contentType = upload.type.split(";")[0];
  if (!upload.size || upload.size > maximumUploadBytes || !clipContentTypes.includes(contentType)) return null;
  if (!(await ownUnexpiredPhoto(actor, { mediaId: photoMediaId, clipMediaId: null }))) return null;
  const mediaId = randomUUID();
  const bytes = Buffer.from(await upload.arrayBuffer());
  await put(mediaPathname(mediaId), bytes, { access: "private", contentType, addRandomSuffix: false, ttlDays: mediaLifetimeDays + 1 });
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
  return mediaId;
}

export type PhotoChoice = { mediaId: string; clipMediaId: string | null };

/** The shape of a photo choice from the browser. Whether the person may use it is checked apart. */
export function isPhotoChoice(value: unknown): value is PhotoChoice {
  const choice = value as PhotoChoice | null;
  return isUuid(choice?.mediaId) && (choice.clipMediaId === null || isUuid(choice.clipMediaId));
}

/** A photo on a slip. Its clip, when it has one, plays on screen. */
export function photoElement(photo: PhotoChoice, description: string): PrintElement {
  return photo.clipMediaId
    ? { type: "photo", mediaId: photo.mediaId, description, clipMediaId: photo.clipMediaId }
    : { type: "photo", mediaId: photo.mediaId, description };
}

/**
 * Whether a photo, and the clip with it, were taken by the person and have not expired, for
 * attaching to something they send.
 */
export async function ownUnexpiredPhoto(actor: { userId: string }, photo: PhotoChoice): Promise<boolean> {
  const found = await database()
    .select({ id: media.id, kind: media.kind, clipOfMediaId: media.clipOfMediaId })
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
  return Boolean(still && (!photo.clipMediaId || clip));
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
  if (stored?.statusCode !== 200) throw new Error(`Media ${mediaId} is missing from Blob storage.`);
  return Buffer.from(await new Response(stored.stream).arrayBuffer());
}

/** The file as a response, for someone the caller has already allowed to see it. */
export async function mediaFileResponse(mediaId: string): Promise<Response> {
  const stored = await get(mediaPathname(mediaId), { access: "private" });
  if (stored?.statusCode !== 200) return new Response(null, { status: 404 });
  return new Response(stored.stream, {
    headers: {
      "Content-Type": stored.blob.contentType,
      "Content-Length": String(stored.blob.size),
      // The file never changes, but who may see it can, so only the viewer's own browser keeps it.
      "Cache-Control": "private, max-age=3600",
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
 * Last in the caller's transaction, after it saved the reference and deleted the row of the photo it
 * replaced: keeps the photo until it is replaced in turn. Clearing Blob's expiry comes last, so a
 * failure there undoes the swap. Delete the replaced file with deleteMediaFiles after the commit.
 */
export async function keepPicture(transaction: DatabaseTransaction, mediaId: string) {
  await transaction.update(media).set({ expiresAt: null }).where(eq(media.id, mediaId));
  await setTtl(mediaPathname(mediaId), { ttlDays: null });
}
