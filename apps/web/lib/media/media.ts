import { randomUUID } from "node:crypto";
import { del, get, put } from "@vercel/blob";
import { and, eq, gt, sql } from "drizzle-orm";
import sharp from "sharp";
import { media } from "@/db/schema";
import { database } from "@/lib/database";

// Photos and short clips people take. Each file lives in the private Vercel Blob store under this
// environment's prefix, named by its media ID. Blob deletes a file a day after its 30 days are up,
// and every read here checks the expiry itself, so nothing is served after 30 days.

export const mediaLifetimeDays = 30;
/** Photos arrive already shrunk by the browser, well under the 1 MB limit of a server action. */
export const maximumUploadBytes = 900_000;
const maximumPhotoSide = 1280;

function mediaPathname(mediaId: string) {
  if (!process.env.BLOB_STORE_ID) throw new Error("Set BLOB_STORE_ID to the private Vercel Blob store that holds photos.");
  return `${process.env.VERCEL_ENV ?? "development"}/media/${mediaId}`;
}

/** Stores a photo as a JPEG without its metadata, such as where it was taken. Returns its ID. */
export async function savePhoto(actor: { userId: string }, upload: Blob): Promise<string | null> {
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
      kind: "photo",
      contentType: "image/jpeg",
      byteSize: jpeg.length,
      expiresAt: sql`now() + make_interval(days => ${mediaLifetimeDays})`,
    });
  return mediaId;
}

/** A photo the person took themselves and that has not expired, for attaching to something they send. */
export async function ownUnexpiredPhoto(actor: { userId: string }, mediaId: string): Promise<boolean> {
  const [found] = await database()
    .select({ id: media.id })
    .from(media)
    .where(
      and(eq(media.id, mediaId), eq(media.ownerUserId, actor.userId), eq(media.kind, "photo"), gt(media.expiresAt, sql`now()`)),
    );
  return Boolean(found);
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
