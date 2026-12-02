import { and, eq, exists, gt, or, sql, type SQL } from "drizzle-orm";
import { keepsake, keepsakeShot, media, message } from "@/db/schema";
import { database } from "@/lib/database";
import { keepsakeOpenTo } from "@/lib/booth/keepsakes";
import { messageReadableBy } from "@/lib/household/messages";

/**
 * Whether a reader may see a stored file: they took it, it is the photo of a message they may
 * read or the clip of such a photo, or it is a photo or clip of a booth keepsake open to them.
 * A signed-out reader passes `null` and can only open keepsakes their cookies open. Expired files
 * are seen by no one.
 */
export async function mayViewMedia(userId: string | null, mediaId: string, guestKeepsakeIds: string[]): Promise<boolean> {
  const ways: SQL[] = [
    exists(
      database()
        .select({ found: sql`1` })
        .from(keepsakeShot)
        .innerJoin(keepsake, eq(keepsake.id, keepsakeShot.keepsakeId))
        .where(
          and(
            or(eq(keepsakeShot.photoMediaId, media.id), eq(keepsakeShot.clipMediaId, media.id)),
            keepsakeOpenTo(userId, guestKeepsakeIds),
          ),
        ),
    ),
  ];
  if (userId)
    ways.push(
      eq(media.ownerUserId, userId),
      exists(
        database()
          .select({ found: sql`1` })
          .from(message)
          .where(and(eq(message.photoMediaId, sql`coalesce(${media.clipOfMediaId}, ${media.id})`), messageReadableBy(userId))),
      ),
    );
  const [found] = await database()
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.id, mediaId), gt(media.expiresAt, sql`now()`), or(...ways)));
  return Boolean(found);
}
