import { randomUUID } from "node:crypto";
import { and, eq, exists, inArray, isNull, ne, sql } from "drizzle-orm";
import { after } from "next/server";
import {
  groupInvite,
  groupPrinter,
  householdUser,
  media,
  printerGroup,
  printerMember,
  printerOwnership,
} from "@/db/schema";
import { database } from "@/lib/database";
import { serviceOrigin } from "@/lib/environment";
import {
  clearPictureTtl,
  deleteMediaFiles,
  expiredPictureRefusal,
  lockUploadedPicture,
  markPictureKept,
} from "@/lib/media/media";
import type { PrintDocument } from "@receipty/shared/print-document";
import { unprintableTextRefusal } from "@/lib/print/render";
import { queueSlips, renderSlip } from "@/lib/print/submit";
import { randomSecret, secretHash } from "@/lib/secrets";
import { cleanGroupName, groupInviteLifetimeDays, maximumGroupNameCharacters } from "./group-limits";
import { memberPrinters } from "./membership";

// Groups. A printer joins a group, and everyone at that printer takes part through it.
// Every member has the same permissions: rename the group, invite a printer, remove any printer.

/** The groups a person takes part in through any of their printers. Pass a group to ask about that one only. */
export function memberGroups(userId: string, groupId?: string) {
  return database()
    .selectDistinct({ id: printerGroup.id, name: printerGroup.name, imageMediaId: printerGroup.imageMediaId })
    .from(printerGroup)
    .innerJoin(groupPrinter, eq(groupPrinter.groupId, printerGroup.id))
    .innerJoin(
      printerOwnership,
      and(eq(printerOwnership.id, groupPrinter.ownershipPeriodId), isNull(printerOwnership.closedAt)),
    )
    .innerJoin(printerMember, eq(printerMember.periodId, printerOwnership.id))
    .where(and(eq(printerMember.userId, userId), groupId ? eq(printerGroup.id, groupId) : undefined))
    .orderBy(printerGroup.name, printerGroup.id);
}

export type GroupPrinter = {
  id: string;
  name: string;
  icon: string;
  color: string;
  /** Set with quiet hours. Null when the household has not set them. */
  timeZone: string | null;
  members: { userId: string; name: string; photoMediaId: string | null }[];
  memberNames: string[];
};

export type GroupWithPrinters = { id: string; name: string; imageMediaId: string | null; printers: GroupPrinter[] };

export function otherPeopleInGroup(group: GroupWithPrinters, viewerUserId: string) {
  return [...new Map(group.printers.flatMap((printer) => printer.members).map((member) => [member.userId, member])).values()]
    .filter((member) => member.userId !== viewerUserId)
    .sort((first, second) => first.name.localeCompare(second.name));
}

/** The open printers in these groups with the people at each, by group ID. The caller checks who may see them. */
async function printersByGroup(groupIds: string[]): Promise<Map<string, GroupPrinter[]>> {
  const rows = await database()
    .select({
      groupId: groupPrinter.groupId,
      id: printerOwnership.id,
      name: printerOwnership.name,
      icon: printerOwnership.icon,
      color: printerOwnership.color,
      timeZone: printerOwnership.timeZone,
      memberName: householdUser.name,
      memberUserId: householdUser.id,
      memberPhotoMediaId: householdUser.image,
    })
    .from(groupPrinter)
    .innerJoin(
      printerOwnership,
      and(eq(printerOwnership.id, groupPrinter.ownershipPeriodId), isNull(printerOwnership.closedAt)),
    )
    .innerJoin(printerMember, eq(printerMember.periodId, printerOwnership.id))
    .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
    .where(inArray(groupPrinter.groupId, groupIds))
    .orderBy(printerOwnership.name, printerOwnership.id, householdUser.name);
  const printersByGroupId = new Map<string, Map<string, GroupPrinter>>();
  for (const { groupId, memberName, memberUserId, memberPhotoMediaId, ...printer } of rows) {
    const printers = printersByGroupId.get(groupId) ?? new Map<string, GroupPrinter>();
    const entry = printers.get(printer.id) ?? { ...printer, members: [], memberNames: [] };
    entry.members.push({ userId: memberUserId, name: memberName, photoMediaId: memberPhotoMediaId });
    entry.memberNames.push(memberName);
    printers.set(printer.id, entry);
    printersByGroupId.set(groupId, printers);
  }
  return new Map([...printersByGroupId].map(([groupId, printers]) => [groupId, [...printers.values()]]));
}

/** The printers in a group with the people at each, or null when the person is not in the group. */
export async function readGroup(actor: { userId: string }, groupId: string): Promise<GroupWithPrinters | null> {
  // The printers are read beside the membership check, and dropped when it fails.
  const [[group], printers] = await Promise.all([memberGroups(actor.userId, groupId), printersByGroup([groupId])]);
  if (!group) return null;
  return { ...group, printers: printers.get(groupId) ?? [] };
}

/** Every group the person is in, with its printers and the people at each, in two queries however many there are. */
export async function readMemberGroups(actor: { userId: string }): Promise<GroupWithPrinters[]> {
  const groups = await memberGroups(actor.userId);
  if (!groups.length) return [];
  const printers = await printersByGroup(groups.map((group) => group.id));
  return groups.map((group) => ({ ...group, printers: printers.get(group.id) ?? [] }));
}

/**
 * Starts a group with one of the person's printers, with the group photo they chose, if any. Returns
 * its ID, or why not: the printer cannot print the name, the person is not a member of that printer, or
 * the photo is not their own unexpired group upload. Throws on a name that is empty or too long.
 */
export async function createGroup(
  actor: { userId: string },
  ownershipPeriodId: string,
  name: string,
  photoMediaId: string | null,
): Promise<{ groupId: string } | { reason: string }> {
  const groupName = cleanGroupName(name);
  if (!groupName) throw new Error(`A group name needs 1 to ${maximumGroupNameCharacters} characters`);
  const refusal = await unprintableTextRefusal(groupName, "this name");
  if (refusal) return refusal;
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return { reason: "You are no longer at that printer. Choose another one." };
  const groupId = await database().transaction(async (transaction) => {
    if (photoMediaId && !(await lockUploadedPicture(transaction, actor, photoMediaId, "group"))) return null;
    const [group] = await transaction
      .insert(printerGroup)
      .values({ name: groupName, imageMediaId: photoMediaId })
      .returning({ id: printerGroup.id });
    await transaction.insert(groupPrinter).values({ groupId: group.id, ownershipPeriodId, joinedAt: sql`now()` });
    if (photoMediaId) await markPictureKept(transaction, photoMediaId);
    return group.id;
  });
  if (!groupId) return expiredPictureRefusal;
  if (photoMediaId) await clearPictureTtl(photoMediaId);
  return { groupId };
}

/**
 * Renames the group and, when `photoMediaId` names a new upload of the person's, makes it the group's
 * photo in place of the last one. Null when saved. Otherwise why not, saving nothing: the printer cannot
 * print the name, they are not in the group, or the photo is not their own unexpired group upload.
 * Throws on a name that is empty or too long.
 */
export async function saveGroupNameAndPhoto(
  actor: { userId: string },
  groupId: string,
  name: string,
  photoMediaId: string | null,
): Promise<{ reason: string } | null> {
  const groupName = cleanGroupName(name);
  if (!groupName) throw new Error(`A group name needs 1 to ${maximumGroupNameCharacters} characters`);
  const refusal = await unprintableTextRefusal(groupName, "this name");
  if (refusal) return refusal;
  const saved = await database().transaction(async (transaction) => {
    const [group] = await transaction
      .select({ imageMediaId: printerGroup.imageMediaId })
      .from(printerGroup)
      .where(and(eq(printerGroup.id, groupId), exists(memberGroups(actor.userId, groupId))))
      .for("update");
    if (!group) return { reason: "You are no longer in this group. Reload the page to see your groups." };
    if (!photoMediaId || photoMediaId === group.imageMediaId) {
      await transaction.update(printerGroup).set({ name: groupName }).where(eq(printerGroup.id, groupId));
      return { keptPhotoId: null as string | null, replacedMediaId: null as string | null };
    }
    if (!(await lockUploadedPicture(transaction, actor, photoMediaId, "group"))) return expiredPictureRefusal;
    await transaction.update(printerGroup).set({ name: groupName, imageMediaId: photoMediaId }).where(eq(printerGroup.id, groupId));
    if (group.imageMediaId) await transaction.delete(media).where(eq(media.id, group.imageMediaId));
    await markPictureKept(transaction, photoMediaId);
    return { keptPhotoId: photoMediaId, replacedMediaId: group.imageMediaId };
  });
  if ("reason" in saved) return saved;
  if (saved.keptPhotoId) await clearPictureTtl(saved.keptPhotoId);
  // The old photo's row went with the transaction, so no one can open it. Its file goes after the response.
  if (saved.replacedMediaId) after(() => deleteMediaFiles([saved.replacedMediaId!]));
  return null;
}

/** Any member of a group can remove any of its printers, their own included. True when one was removed. */
export async function removeGroupPrinter(
  actor: { userId: string },
  groupId: string,
  ownershipPeriodId: string,
): Promise<boolean> {
  const removed = await database()
    .delete(groupPrinter)
    .where(
      and(
        eq(groupPrinter.groupId, groupId),
        eq(groupPrinter.ownershipPeriodId, ownershipPeriodId),
        exists(memberGroups(actor.userId, groupId)),
      ),
    )
    .returning({ groupId: groupPrinter.groupId });
  return removed.length === 1;
}

function slip(heading: string, body: string): PrintDocument {
  return { version: 1, theme: "message", elements: [{ type: "heading", text: heading }, { type: "text", text: body }] };
}

export const groupInviteExpiry = (lifetimeDays: number) => new Date(Date.now() + lifetimeDays * 24 * 60 * 60 * 1000);

/** A group invite slip. Group settings previews it with a sample code. */
export function groupInviteDocument(groupName: string, expiresAt: Date, href: string): PrintDocument {
  const invitation = slip(
    "Group invitation",
    `Add your printer to ${groupName}. Valid until ${expiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}.`,
  );
  invitation.elements.push({ type: "qr", href, label: "Join the group" });
  return invitation;
}

/**
 * Prints a reusable invitation on one of the person's own printers in the group.
 * False when they are not in the group through that printer.
 */
export async function printGroupInvite(
  actor: { userId: string },
  groupId: string,
  ownershipPeriodId: string,
  lifetimeDays: (typeof groupInviteLifetimeDays)[number],
): Promise<boolean> {
  if (!groupInviteLifetimeDays.includes(lifetimeDays)) throw new Error("A group invite lasts 60, 14 or 1 days");
  const [[group], [printer]] = await Promise.all([
    memberGroups(actor.userId, groupId),
    database()
      .select({ id: groupPrinter.ownershipPeriodId })
      .from(groupPrinter)
      .where(
        and(
          eq(groupPrinter.groupId, groupId),
          eq(groupPrinter.ownershipPeriodId, ownershipPeriodId),
          exists(memberPrinters(actor.userId, ownershipPeriodId)),
        ),
      ),
  ]);
  if (!group || !printer) return false;
  const secret = randomSecret();
  const inviteId = randomUUID();
  const expiresAt = groupInviteExpiry(lifetimeDays);
  const invitationSlip = await renderSlip(
    groupInviteDocument(group.name, expiresAt, `${serviceOrigin()}/group-invites/${inviteId}#${secret}`),
  );
  await database().transaction(async (transaction) => {
    await transaction.insert(groupInvite).values({ id: inviteId, groupId, secretHash: secretHash(secret), expiresAt });
    await queueSlips(transaction, [
      { slip: invitationSlip, ownershipPeriodId, submittedByUserId: actor.userId, keptInHistory: false },
    ]);
  });
  return true;
}

/** The person's own printers as choices for joining a group: who comes with each, and whether it is already in. */
export async function readJoinCandidates(actor: { userId: string }, groupId: string) {
  const ownPrinters = await memberPrinters(actor.userId);
  const rows = ownPrinters.length
    ? await database()
        .select({
          printerId: printerMember.periodId,
          memberName: householdUser.name,
          inGroup: sql<boolean>`EXISTS (SELECT 1 FROM ${groupPrinter} WHERE ${groupPrinter.groupId} = ${groupId} AND ${groupPrinter.ownershipPeriodId} = ${printerMember.periodId})`,
        })
        .from(printerMember)
        .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
        .where(inArray(printerMember.periodId, ownPrinters.map((printer) => printer.id)))
        .orderBy(householdUser.name)
    : [];
  return ownPrinters.map((printer) => ({
    id: printer.id,
    name: printer.name,
    icon: printer.icon,
    color: printer.color,
    memberNames: rows.filter((row) => row.printerId === printer.id).map((row) => row.memberName),
    inGroup: rows.some((row) => row.printerId === printer.id && row.inGroup),
  }));
}

/** What an invitation is for. Null when there is no such invitation. Reading it does not need the secret. */
export async function readGroupInvite(inviteId: string) {
  const [invite] = await database()
    .select({ groupId: groupInvite.groupId, groupName: printerGroup.name, expired: sql<boolean>`${groupInvite.expiresAt} <= now()` })
    .from(groupInvite)
    .innerJoin(printerGroup, eq(printerGroup.id, groupInvite.groupId))
    .where(eq(groupInvite.id, inviteId));
  return invite ?? null;
}

export type JoinGroupRefusalReason = "session_expired" | "invalid_code" | "expired" | "printer_unavailable";

export type JoinGroupResult =
  | { outcome: "joined" | "already_member"; groupId: string }
  | { outcome: "refused"; reason: JoinGroupRefusalReason };

/**
 * Adds one of the person's printers to the group a valid invitation names. The first time a printer
 * joins, every printer already in the group gets a slip saying so, and the new printer gets a welcome.
 */
export async function joinGroup(
  actor: { userId: string; name: string },
  inviteId: string,
  secret: string,
  ownershipPeriodId: string,
): Promise<JoinGroupResult> {
  const [[invite], [printer]] = await Promise.all([
    database()
      .select({
        groupId: groupInvite.groupId,
        groupName: printerGroup.name,
        secretHash: groupInvite.secretHash,
        expired: sql<boolean>`${groupInvite.expiresAt} <= now()`,
      })
      .from(groupInvite)
      .innerJoin(printerGroup, eq(printerGroup.id, groupInvite.groupId))
      .where(eq(groupInvite.id, inviteId)),
    memberPrinters(actor.userId, ownershipPeriodId),
  ]);
  if (!invite || invite.secretHash !== secretHash(secret)) return { outcome: "refused", reason: "invalid_code" };
  if (invite.expired) return { outcome: "refused", reason: "expired" };
  if (!printer) return { outcome: "refused", reason: "printer_unavailable" };
  const [notice, welcome] = await Promise.all([
    renderSlip(slip(`${printer.name} joined ${invite.groupName}`, `${actor.name} joined through ${printer.name}.`)),
    renderSlip(slip(`Welcome to ${invite.groupName}, ${printer.name}!`, "Your first group receipt.")),
  ]);
  return database().transaction(async (transaction) => {
    const joined = await transaction
      .insert(groupPrinter)
      .values({ groupId: invite.groupId, ownershipPeriodId, joinedAt: sql`now()` })
      .onConflictDoNothing()
      .returning({ groupId: groupPrinter.groupId });
    if (!joined.length) return { outcome: "already_member", groupId: invite.groupId };
    const printersAlreadyInGroup = await transaction
      .select({ id: groupPrinter.ownershipPeriodId })
      .from(groupPrinter)
      .innerJoin(
        printerOwnership,
        and(eq(printerOwnership.id, groupPrinter.ownershipPeriodId), isNull(printerOwnership.closedAt)),
      )
      .where(and(eq(groupPrinter.groupId, invite.groupId), ne(groupPrinter.ownershipPeriodId, ownershipPeriodId)));
    await queueSlips(transaction, [
      ...printersAlreadyInGroup.map(({ id }) => ({
        slip: notice,
        ownershipPeriodId: id,
        submittedByUserId: actor.userId,
        keptInHistory: true,
      })),
      { slip: welcome, ownershipPeriodId, submittedByUserId: actor.userId, keptInHistory: true },
    ]);
    return { outcome: "joined", groupId: invite.groupId };
  });
}
