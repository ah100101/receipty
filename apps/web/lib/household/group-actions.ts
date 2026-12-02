"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import {
  createGroup,
  groupInviteLifetimeDays,
  joinGroup,
  maximumGroupNameCharacters,
  printGroupInvite,
  removeGroupPrinter,
  saveGroupNameAndPhoto,
} from "./groups";
import { fullModeMember } from "./session";
import { isUuid } from "./store";

// Groups are part of full mode. Every action acts as the signed-in person. The navigation lists each
// person's groups with their printers' colours, so every change to a group refreshes the page.

const isGroupName = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.trim().length <= maximumGroupNameCharacters;
/** No photo, or the media ID of one the person uploaded for the group. */
const isPhotoChoice = (value: unknown): value is string | null => value === null || isUuid(value);

/** Starts a group with one of the person's printers, then opens it. Returns only when the group could not be made. */
export async function createGroupAction(printerId: string, name: string, photoMediaId: string | null): Promise<void> {
  const person = await fullModeMember();
  if (!person || !isUuid(printerId) || !isGroupName(name) || !isPhotoChoice(photoMediaId)) return;
  const groupId = await createGroup(person, printerId, name, photoMediaId);
  if (!groupId) return;
  refresh();
  redirect("/groups/" + groupId);
}

export async function saveGroupNameAndPhotoAction(groupId: string, name: string, photoMediaId: string | null): Promise<boolean> {
  const person = await fullModeMember();
  if (
    !person ||
    !isUuid(groupId) ||
    !isGroupName(name) ||
    !isPhotoChoice(photoMediaId) ||
    !(await saveGroupNameAndPhoto(person, groupId, name, photoMediaId))
  )
    return false;
  refresh();
  return true;
}

export async function removeGroupPrinterAction(groupId: string, printerId: string): Promise<boolean> {
  const person = await fullModeMember();
  if (!person || !isUuid(groupId) || !isUuid(printerId) || !(await removeGroupPrinter(person, groupId, printerId)))
    return false;
  refresh();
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
 * comes from the slip's QR code. Returns only when the invitation is refused.
 */
export async function joinGroupAction(inviteId: string, secret: string, printerId: string): Promise<void> {
  const person = await fullModeMember();
  if (!person || !isUuid(inviteId) || !isUuid(printerId) || typeof secret !== "string" || !/^[\w-]{43}$/.test(secret))
    return;
  const joined = await joinGroup(person, inviteId, secret, printerId);
  if (joined.outcome === "refused") return;
  refresh();
  redirect("/groups/" + joined.groupId);
}
