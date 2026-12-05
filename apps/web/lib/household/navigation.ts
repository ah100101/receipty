import { cache } from "react";
import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { groupPrinter, householdUser, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { fullModeEnabled } from "@/lib/environment";
import { memberGroups } from "./groups";
import { cachedMemberPrinters } from "@/lib/cached-reads";

export type NavigationPrinter = { id: string; name: string; icon: string; color: string };
/** `printerColors` lists the colours of the group's printers, ordered by printer name, for its mosaic. */
export type NavigationGroup = { id: string; name: string; photoMediaId: string | null; printerColors: string[] };
/** Someone at a printer in one of the reader's groups. `groupIds` lists the groups they share, in sidebar order. */
export type NavigationPerson = { userId: string; name: string; photoMediaId: string | null; color: string; groupIds: string[] };
export type WorkspaceNavigationData = {
  printers: NavigationPrinter[];
  /** Null outside full mode, which has no groups. */
  groups: NavigationGroup[] | null;
  /** Null outside full mode, which has no groups. */
  people: NavigationPerson[] | null;
};

/**
 * Everything the sidebar and the phone drawer list for one person. Both render it in the same request,
 * so the read is shared between them.
 */
export const readWorkspaceNavigation = cache(async (userId: string): Promise<WorkspaceNavigationData> => {
  // Service mode has no groups, so it does not read them.
  const [ownPrinters, memberships] = await Promise.all([cachedMemberPrinters(userId), fullModeEnabled() ? memberGroups(userId) : null]);
  const printers = ownPrinters.map(({ id, name, icon, color }) => ({ id, name, icon, color }));
  if (!memberships) return { printers, groups: null, people: null };
  const groupIds = memberships.map((group) => group.id);
  if (!groupIds.length) return { printers, groups: [], people: [] };

  const openPrinterInGroup = and(eq(printerOwnership.id, groupPrinter.ownershipPeriodId), isNull(printerOwnership.closedAt));
  const [groupPrinterColors, sharedMembers] = await Promise.all([
    database()
      .select({ groupId: groupPrinter.groupId, color: printerOwnership.color })
      .from(groupPrinter)
      .innerJoin(printerOwnership, openPrinterInGroup)
      .where(inArray(groupPrinter.groupId, groupIds))
      .orderBy(printerOwnership.name, printerOwnership.id),
    database()
      .select({
        groupId: groupPrinter.groupId,
        userId: householdUser.id,
        name: householdUser.name,
        photoMediaId: householdUser.image,
        color: printerOwnership.color,
      })
      .from(groupPrinter)
      .innerJoin(printerOwnership, openPrinterInGroup)
      .innerJoin(printerMember, eq(printerMember.periodId, printerOwnership.id))
      .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
      .where(and(inArray(groupPrinter.groupId, groupIds), ne(householdUser.id, userId)))
      .orderBy(householdUser.name, householdUser.id, printerOwnership.name, printerOwnership.id),
  ]);

  const groups = memberships.map((group) => ({
    id: group.id,
    name: group.name,
    photoMediaId: group.imageMediaId,
    printerColors: groupPrinterColors.filter((row) => row.groupId === group.id).map((row) => row.color),
  }));
  const people = new Map<string, NavigationPerson>();
  for (const row of sharedMembers) {
    // Rows arrive ordered by printer name, so a person's colour is that of their first printer in a shared group.
    const person = people.get(row.userId) ?? {
      userId: row.userId,
      name: row.name,
      photoMediaId: row.photoMediaId,
      color: row.color,
      groupIds: [],
    };
    person.groupIds.push(row.groupId);
    people.set(row.userId, person);
  }
  for (const person of people.values()) {
    const shared = new Set(person.groupIds);
    person.groupIds = groupIds.filter((groupId) => shared.has(groupId));
  }
  return { printers, groups, people: [...people.values()] };
});
