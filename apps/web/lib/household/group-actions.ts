"use server";
import { refresh, updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { groupTag, printerTag } from "@/lib/cache-tags";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";
import { cleanGroupName, groupInviteLifetimeDays } from "./group-limits";
import {
  createGroup,
  joinGroup,
  memberGroups,
  printGroupInvite,
  removeGroupPrinter,
  saveGroupNameAndPhoto,
  type JoinGroupRefusalReason,
} from "./groups";
import { fullModeMember } from "./session";
import { isUuid } from "@/lib/uuid";

// Groups are part of full mode. Every action acts as the signed-in person. The navigation lists each
// person's groups with their printers' colors, so every change to a group refreshes the page.

/** No photo, or the media ID of one the person uploaded for the group. */
const isPhotoChoice = (value: unknown): value is string | null => value === null || isUuid(value);

/** Starts a group with one of the person's printers, then opens it. Returns only when the group could not be made, with why. */
export async function createGroupAction(printerId: string, name: string, photoMediaId: string | null): Promise<{ reason: string }> {
  const person = await fullModeMember();
  if (!person || !isUuid(printerId) || !cleanGroupName(name) || !isPhotoChoice(photoMediaId))
    return { reason: "Could not create this group." };
  const created = await createGroup(person, printerId, name, photoMediaId);
  if ("reason" in created) return created;
  updateTag(printerTag(printerId));
  refresh();
  redirect("/groups/" + created.groupId);
}

/** Renames the group and saves its new photo, if any. Null when saved. Otherwise why not. */
export async function saveGroupNameAndPhotoAction(
  groupId: string,
  name: string,
  photoMediaId: string | null,
): Promise<{ reason: string } | null> {
  const person = await fullModeMember();
  if (!person || !isUuid(groupId) || !cleanGroupName(name) || !isPhotoChoice(photoMediaId))
    return { reason: "Could not save this group." };
  const refusal = await saveGroupNameAndPhoto(person, groupId, name, photoMediaId);
  if (refusal) return refusal;
  updateTag(groupTag(groupId));
  refresh();
  return null;
}

/**
 * Removes a printer from the group. When it was the person's last printer there, they can no longer see
 * the group, so they go on to start or join another. False when the printer was not in the group.
 */
export async function removeGroupPrinterAction(groupId: string, printerId: string): Promise<boolean> {
  const person = await fullModeMember();
  if (!person || !isUuid(groupId) || !isUuid(printerId) || !(await removeGroupPrinter(person, groupId, printerId)))
    return false;
  updateTag(groupTag(groupId));
  updateTag(printerTag(printerId));
  const [stillInGroup] = await memberGroups(person.userId, groupId);
  refresh();
  if (!stillInGroup) redirect("/groups/new");
  return true;
}

/** Prints a reusable invitation on one of the person's printers in the group. */
export async function printGroupInviteAction(groupId: string, printerId: string, lifetimeDays: number): Promise<boolean> {
  const person = await fullModeMember();
  const lifetime = groupInviteLifetimeDays.find((days) => days === lifetimeDays);
  return !!person && isUuid(groupId) && isUuid(printerId) && !!lifetime && printGroupInvite(person, groupId, printerId, lifetime);
}

/**
 * Adds one of the person's printers to the group on a printed invitation, then opens the group. `secret`
 * comes from the slip's QR code. Returns a typed refusal reason only when the invitation is refused.
 */
export async function joinGroupAction(
  inviteId: string,
  secret: string,
  printerId: string,
): Promise<{ reason: JoinGroupRefusalReason } | void> {
  const person = await fullModeMember();
  if (!person) return { reason: "session_expired" };
  if (!isUuid(inviteId) || !hasRandomSecretShape(secret)) return { reason: "invalid_code" };
  if (!isUuid(printerId)) return { reason: "printer_unavailable" };
  const joined = await joinGroup(person, inviteId, secret, printerId);
  if (joined.outcome === "refused") return { reason: joined.reason };
  if (joined.outcome === "joined") {
    updateTag(groupTag(joined.groupId));
    updateTag(printerTag(printerId));
  }
  refresh();
  redirect("/groups/" + joined.groupId);
}
