import { and, eq, exists, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { householdUser, message, printJob, printerGroup, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { readGroup } from "./groups";
import { messageReadableBy } from "./messages";

export type ReplyTarget =
  | { kind: "redirect"; href: string }
  | { kind: "choose-printer"; senderName: string; groupId: string; groupName: string; printers: { id: string; name: string }[] }
  | { kind: "for-someone-else"; addressedToName: string }
  | { kind: "self-message"; groupId: string; groupName: string }
  | { kind: "from-own-printer"; groupId: string; groupName: string }
  | { kind: "sender-left-group"; departedName: string; groupId: string; groupName: string; isDirectMessage: boolean }
  | { kind: "not-in-group" }
  | { kind: "no-access" };

export type ReplyTargetInput = {
  viewerUserId: string;
  groupId: string;
  groupName: string;
  audience: "everyone" | "printers" | "person";
  senderUserId: string;
  senderName: string;
  addressedToUserId: string | null;
  addressedToName: string | null;
  viewerCanReadMessage: boolean;
  viewerAtDestinationPrinter: boolean;
  viewerInGroup: boolean;
  groupPrinters: readonly { id: string; name: string; memberUserIds: readonly string[] }[];
};

/**
 * Pure routing decision for scanning a printed receipt's reply QR code.
 * Never widens a printer reply into an Everyone broadcast, never guesses between multiple sender
 * households, and never leaks recipient names to outsiders.
 */
export function decideReplyTarget(input: ReplyTargetInput): ReplyTarget {
  const {
    viewerUserId,
    groupId,
    groupName,
    audience,
    senderUserId,
    senderName,
    addressedToUserId,
    addressedToName,
    viewerCanReadMessage,
    viewerAtDestinationPrinter,
    viewerInGroup,
    groupPrinters,
  } = input;

  if (audience === "person") {
    if (!addressedToUserId || !addressedToName) {
      throw new Error(`Direct message in group ${groupId} has no addressed recipient.`);
    }
    const viewerIsParticipant = viewerUserId === senderUserId || viewerUserId === addressedToUserId;
    if (!viewerIsParticipant) {
      return viewerAtDestinationPrinter ? { kind: "for-someone-else", addressedToName } : { kind: "no-access" };
    }
    if (!viewerInGroup) return { kind: "not-in-group" };
    if (senderUserId === addressedToUserId) return { kind: "self-message", groupId, groupName };
    const otherUserId = viewerUserId === senderUserId ? addressedToUserId : senderUserId;
    const otherName = viewerUserId === senderUserId ? addressedToName : senderName;
    const otherStillInGroup = groupPrinters.some((printer) => printer.memberUserIds.includes(otherUserId));
    if (!otherStillInGroup) {
      return { kind: "sender-left-group", departedName: otherName, groupId, groupName, isDirectMessage: true };
    }
    return { kind: "redirect", href: `/groups/${groupId}/people/${otherUserId}` };
  }

  if (!viewerInGroup) {
    return viewerAtDestinationPrinter ? { kind: "not-in-group" } : { kind: "no-access" };
  }
  if (!viewerCanReadMessage) return { kind: "no-access" };

  const senderPrinters = groupPrinters.filter((printer) => printer.memberUserIds.includes(senderUserId));
  if (!senderPrinters.length) {
    return { kind: "sender-left-group", departedName: senderName, groupId, groupName, isDirectMessage: false };
  }
  if (senderPrinters.some((printer) => printer.memberUserIds.includes(viewerUserId))) {
    return { kind: "from-own-printer", groupId, groupName };
  }
  if (senderPrinters.length > 1) {
    return {
      kind: "choose-printer",
      senderName,
      groupId,
      groupName,
      printers: senderPrinters.map(({ id, name }) => ({ id, name })),
    };
  }
  return { kind: "redirect", href: `/groups/${groupId}?toPrinter=${senderPrinters[0].id}` };
}

/** Resolves where scanning a receipt's `/reply/[messageId]` QR code sends this signed-in person. Null if no such message. */
export async function resolveReplyTarget(actor: { userId: string }, messageId: string): Promise<ReplyTarget | null> {
  const addressedTo = alias(householdUser, "addressed_to");
  const atADestinationPrinter = exists(
    database()
      .select({ found: sql`1` })
      .from(printJob)
      .innerJoin(printerMember, and(eq(printerMember.periodId, printJob.ownershipPeriodId), eq(printerMember.userId, actor.userId)))
      .innerJoin(printerOwnership, and(eq(printerOwnership.id, printJob.ownershipPeriodId), isNull(printerOwnership.closedAt)))
      .where(eq(printJob.messageId, message.id)),
  );
  const [found] = await database()
    .select({
      groupId: message.groupId,
      groupName: printerGroup.name,
      audience: message.audience,
      senderUserId: message.senderUserId,
      senderName: householdUser.name,
      addressedToUserId: message.addressedToUserId,
      addressedToName: addressedTo.name,
      viewerCanReadMessage: sql<boolean>`${messageReadableBy(actor.userId)}`,
      viewerAtDestinationPrinter: sql<boolean>`${atADestinationPrinter}`,
    })
    .from(message)
    .innerJoin(printerGroup, eq(printerGroup.id, message.groupId))
    .innerJoin(householdUser, eq(householdUser.id, message.senderUserId))
    .leftJoin(addressedTo, eq(addressedTo.id, message.addressedToUserId))
    .where(eq(message.id, messageId));
  if (!found) return null;

  const group = await readGroup(actor, found.groupId);
  return decideReplyTarget({
    ...found,
    viewerUserId: actor.userId,
    viewerInGroup: Boolean(group),
    groupPrinters: group
      ? group.printers.map((printer) => ({
          id: printer.id,
          name: printer.name,
          memberUserIds: printer.members.map((member) => member.userId),
        }))
      : [],
  });
}
