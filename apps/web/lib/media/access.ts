import { and, eq, exists, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  groupPrinter,
  householdUser,
  keepsake,
  keepsakeShot,
  media,
  message,
  messageMedia,
  printerGroup,
  printerMember,
  printerOwnership,
} from "@/db/schema";
import { database } from "@/lib/database";
import { keepsakeOpenTo } from "@/lib/booth/keepsakes";
import { messageReadableBy } from "@/lib/household/messages";
import { mediaKept } from "./media";

/**
 * Whether a reader may see a stored file: they took it, it is the photo of a message they may
 * read or the clip of such a photo, or it is a photo or clip of a booth keepsake open to them.
 * A person's profile photo opens for anyone who shares an open printer or a group with them, or
 * may read a message they sent. A group's photo opens for the group's members. A signed-out reader
 * passes `null` and can only open keepsakes their cookies open. Expired files are seen by no one.
 */
export async function mayViewMedia(userId: string | null, mediaId: string, guestKeepsakeIds: string[]): Promise<boolean> {
  const ways: (SQL | undefined)[] = [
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
  if (userId) {
    const readerMembership = alias(printerMember, "reader_membership");
    const readerOwnership = alias(printerOwnership, "reader_ownership");
    const ownerMembership = alias(printerMember, "owner_membership");
    const ownerOwnership = alias(printerOwnership, "owner_ownership");
    const ownerGroupPrinter = alias(groupPrinter, "owner_group_printer");
    const isTheirProfilePhoto = exists(
      database()
        .select({ found: sql`1` })
        .from(householdUser)
        .where(and(eq(householdUser.id, media.ownerUserId), eq(householdUser.image, sql`${media.id}::text`))),
    );
    const sharesAPrinter = exists(
      database()
        .select({ found: sql`1` })
        .from(ownerMembership)
        .innerJoin(ownerOwnership, and(eq(ownerOwnership.id, ownerMembership.periodId), isNull(ownerOwnership.closedAt)))
        .innerJoin(readerMembership, and(eq(readerMembership.periodId, ownerMembership.periodId), eq(readerMembership.userId, userId)))
        .where(eq(ownerMembership.userId, media.ownerUserId)),
    );
    const sharesAGroup = exists(
      database()
        .select({ found: sql`1` })
        .from(groupPrinter)
        .innerJoin(readerOwnership, and(eq(readerOwnership.id, groupPrinter.ownershipPeriodId), isNull(readerOwnership.closedAt)))
        .innerJoin(readerMembership, and(eq(readerMembership.periodId, readerOwnership.id), eq(readerMembership.userId, userId)))
        .innerJoin(ownerGroupPrinter, eq(ownerGroupPrinter.groupId, groupPrinter.groupId))
        .innerJoin(ownerOwnership, and(eq(ownerOwnership.id, ownerGroupPrinter.ownershipPeriodId), isNull(ownerOwnership.closedAt)))
        .innerJoin(ownerMembership, and(eq(ownerMembership.periodId, ownerOwnership.id), eq(ownerMembership.userId, media.ownerUserId))),
    );
    // Their messages stay in the feed after they leave the group, and their photo stays beside them.
    const sentAMessageTheyMayRead = exists(
      database()
        .select({ found: sql`1` })
        .from(message)
        .where(and(eq(message.senderUserId, media.ownerUserId), messageReadableBy(userId))),
    );
    const isTheirGroupsPhoto = exists(
      database()
        .select({ found: sql`1` })
        .from(printerGroup)
        .innerJoin(groupPrinter, eq(groupPrinter.groupId, printerGroup.id))
        .innerJoin(printerOwnership, and(eq(printerOwnership.id, groupPrinter.ownershipPeriodId), isNull(printerOwnership.closedAt)))
        .innerJoin(printerMember, and(eq(printerMember.periodId, printerOwnership.id), eq(printerMember.userId, userId)))
        .where(eq(printerGroup.imageMediaId, media.id)),
    );
    ways.push(
      eq(media.ownerUserId, userId),
      exists(
        database()
          .select({ found: sql`1` })
          .from(message)
          .where(and(eq(message.photoMediaId, sql`coalesce(${media.clipOfMediaId}, ${media.id})`), messageReadableBy(userId))),
      ),
      exists(
        database()
          .select({ found: sql`1` })
          .from(messageMedia)
          .innerJoin(message, eq(message.id, messageMedia.messageId))
          .where(and(eq(messageMedia.mediaId, media.id), messageReadableBy(userId))),
      ),
      and(eq(media.kind, "profile"), isTheirProfilePhoto, or(sharesAPrinter, sharesAGroup, sentAMessageTheyMayRead)),
      and(eq(media.kind, "group"), isTheirGroupsPhoto),
    );
  }
  const [found] = await database()
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.id, mediaId), mediaKept, or(...ways)));
  return Boolean(found);
}
