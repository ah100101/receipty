import { and, eq, exists, gt, or, sql } from "drizzle-orm";
import { media, message } from "@/db/schema";
import { database } from "@/lib/database";
import { messageReadableBy } from "@/lib/household/messages";

/**
 * Whether a person may see a stored file: they took it, or it is the photo of a message they may
 * read, or the clip of such a photo. Expired files are seen by no one.
 */
export async function mayViewMedia(actor: { userId: string }, mediaId: string): Promise<boolean> {
  const [found] = await database()
    .select({ id: media.id })
    .from(media)
    .where(
      and(
        eq(media.id, mediaId),
        gt(media.expiresAt, sql`now()`),
        or(
          eq(media.ownerUserId, actor.userId),
          exists(
            database()
              .select({ found: sql`1` })
              .from(message)
              .where(
                and(
                  eq(message.photoMediaId, sql`coalesce(${media.clipOfMediaId}, ${media.id})`),
                  messageReadableBy(actor.userId),
                ),
              ),
          ),
        ),
      ),
    );
  return Boolean(found);
}
