"use server";
import { fullModeEnabled, prototypeEnabled } from "@/lib/environment";
import {
  createGroup,
  groupInviteLifetimeDays,
  joinGroup,
  maximumGroupNameCharacters,
  printGroupInvite,
  removeGroupPrinter,
  renameGroup,
  type JoinGroupResult,
} from "./groups";
import { householdSession } from "./session";
import { uuidPattern } from "./store";

// Groups are part of full mode. Every action acts as the signed-in person.

async function signedInPerson() {
  if (prototypeEnabled() || !fullModeEnabled()) return null;
  const session = await householdSession();
  return session ? { userId: session.user.id, name: session.user.name } : null;
}
const isUuid = (value: unknown): value is string => typeof value === "string" && uuidPattern.test(value);
const isGroupName = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.trim().length <= maximumGroupNameCharacters;

/** Starts a group with one of the person's printers. Returns the new group's ID. */
export async function createGroupAction(printerId: string, name: string): Promise<string | null> {
  const person = await signedInPerson();
  if (!person || !isUuid(printerId) || !isGroupName(name)) return null;
  return createGroup(person, printerId, name);
}

export async function renameGroupAction(groupId: string, name: string): Promise<boolean> {
  const person = await signedInPerson();
  return !!person && isUuid(groupId) && isGroupName(name) && renameGroup(person, groupId, name);
}

export async function removeGroupPrinterAction(groupId: string, printerId: string): Promise<boolean> {
  const person = await signedInPerson();
  return !!person && isUuid(groupId) && isUuid(printerId) && removeGroupPrinter(person, groupId, printerId);
}

/** Prints a reusable invitation on one of the person's printers in the group. */
export async function printGroupInviteAction(groupId: string, printerId: string, lifetimeDays: number): Promise<boolean> {
  const person = await signedInPerson();
  const lifetime = groupInviteLifetimeDays.find((days) => days === lifetimeDays);
  return !!person && isUuid(groupId) && isUuid(printerId) && !!lifetime && printGroupInvite(person, groupId, printerId, lifetime);
}

/** Adds one of the person's printers to the group on a printed invitation. `secret` comes from the slip's QR code. */
export async function joinGroupAction(inviteId: string, secret: string, printerId: string): Promise<JoinGroupResult> {
  const person = await signedInPerson();
  if (!person || !isUuid(inviteId) || !isUuid(printerId) || typeof secret !== "string" || !/^[\w-]{43}$/.test(secret))
    return { outcome: "refused" };
  return joinGroup(person, inviteId, secret, printerId);
}
