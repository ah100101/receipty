import { and, eq, isNull, ne } from "drizzle-orm";
import { after } from "next/server";
import { householdPasskey, householdUser, media } from "@/db/schema";
import { database } from "@/lib/database";
import { clearPictureTtl, deleteMediaFiles, lockUploadedPicture, markPictureKept } from "@/lib/media/media";

/**
 * Saves the person's display name and, when `photoMediaId` names a new upload of theirs, makes it
 * their profile photo in place of the last one. False, saving nothing, when the photo is not their
 * own unexpired profile upload.
 */
export async function saveProfile(actor: { userId: string }, name: string, photoMediaId: string | null): Promise<boolean> {
  const outcome = await database().transaction(async (transaction) => {
    const [person] = await transaction
      .select({ image: householdUser.image })
      .from(householdUser)
      .where(eq(householdUser.id, actor.userId))
      .for("update");
    if (!person) throw new Error(`Person ${actor.userId} has no account.`);
    if (!photoMediaId || photoMediaId === person.image) {
      await transaction.update(householdUser).set({ name }).where(eq(householdUser.id, actor.userId));
      return { keptPhotoId: null as string | null, replaced: [] as string[] };
    }
    if (!(await lockUploadedPicture(transaction, actor, photoMediaId, "profile"))) return null;
    await transaction.update(householdUser).set({ name, image: photoMediaId }).where(eq(householdUser.id, actor.userId));
    // The photo it replaces is their kept profile photo.
    const replacedPhotos = await transaction
      .delete(media)
      .where(and(eq(media.ownerUserId, actor.userId), eq(media.kind, "profile"), isNull(media.expiresAt), ne(media.id, photoMediaId)))
      .returning({ id: media.id });
    await markPictureKept(transaction, photoMediaId);
    return { keptPhotoId: photoMediaId, replaced: replacedPhotos.map((photo) => photo.id) };
  });
  if (!outcome) return false;
  if (outcome.keptPhotoId) await clearPictureTtl(outcome.keptPhotoId);
  // The old photo's row went with the transaction, so no one can open it. Its file goes after the response.
  if (outcome.replaced.length) after(() => deleteMediaFiles(outcome.replaced));
  return true;
}

/** When each of the person's passkeys was added, oldest first. */
export function listOwnPasskeys(actor: { userId: string }) {
  return database()
    .select({ id: householdPasskey.id, createdAt: householdPasskey.createdAt })
    .from(householdPasskey)
    .where(eq(householdPasskey.userId, actor.userId))
    .orderBy(householdPasskey.createdAt);
}
