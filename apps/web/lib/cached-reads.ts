import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { earlierTurnsOfOpenChat, type SavedChatTurn } from "@/lib/agent/chats";
import { readAiAllowance, type AiAllowance } from "@/lib/agent/usage";
import {
  aiAllowanceTag,
  earlierTurnsTag,
  groupTag,
  memberPrintersTag,
  printerTag,
  userProfileTag,
} from "@/lib/cache-tags";
import { fullModeEnabled } from "@/lib/environment";
import { memberPrinters } from "@/lib/household/membership";
import { loadWorkspaceNavigation, type WorkspaceNavigationData } from "@/lib/household/navigation";

// Regional Vercel Runtime Cache (`"use cache: remote"`) wrappers for read-only RSC rendering.
// Domain modules stay free of Next.js cache imports so CLI scripts, Node tests and write/enforcement
// paths always talk directly to Postgres. Callers must authenticate outside and pass primitive IDs.

// Short expiry keeps out-of-band CLI revocations (scripts/device-admin.ts) bounded while matching
// AgentChatShell's 60s private client stale window so nested caches don't clamp it downward.
const runtimeCacheLife = { stale: 60, revalidate: 60, expire: 300 } as const;

async function remoteMemberPrinters(userId: string) {
  "use cache: remote";
  cacheLife(runtimeCacheLife);
  const printers = await memberPrinters(userId);
  cacheTag(memberPrintersTag(userId), ...printers.map((printer) => printerTag(printer.id)));
  return printers;
}

/** Per-request and regional Runtime Cache list of the printers a person belongs to now, for RSC reads. */
export const cachedMemberPrinters = cache(async (userId: string) => remoteMemberPrinters(userId));

/** Per-request and regional Runtime Cache membership lookup for one printer, for RSC reads. */
export async function cachedMemberPrinter(userId: string, periodId: string) {
  return (await cachedMemberPrinters(userId)).find((printer) => printer.id === periodId);
}

async function remoteWorkspaceNavigation(userId: string, fullMode: boolean): Promise<WorkspaceNavigationData> {
  "use cache: remote";
  cacheLife(runtimeCacheLife);
  const { navigation, groupPrinterIds } = await loadWorkspaceNavigation(userId, fullMode);
  const tags = new Set<string>([memberPrintersTag(userId)]);
  for (const printer of navigation.printers) tags.add(printerTag(printer.id));
  for (const printerId of groupPrinterIds) tags.add(printerTag(printerId));
  for (const group of navigation.groups ?? []) tags.add(groupTag(group.id));
  for (const person of navigation.people ?? []) tags.add(userProfileTag(person.userId));
  cacheTag(...tags);
  return navigation;
}

/** Per-request and regional Runtime Cache read of a person's sidebar and drawer navigation. */
export const cachedWorkspaceNavigation = cache(async (userId: string) =>
  remoteWorkspaceNavigation(userId, fullModeEnabled()),
);

async function remoteAiAllowance(ownershipPeriodId: string, utcMonthKey: string): Promise<AiAllowance> {
  "use cache: remote";
  // Keyed with UTC YYYY-MM (and passed into cacheTag so the compiler retains it in the cache key)
  // so month rollover at 00:00 UTC misses last month's entry immediately.
  cacheLife(runtimeCacheLife);
  cacheTag(aiAllowanceTag(ownershipPeriodId), `${aiAllowanceTag(ownershipPeriodId)}:${utcMonthKey}`);
  return readAiAllowance(ownershipPeriodId);
}

/** Regional Runtime Cache read of this month's AI allowance for RSC display. Enforcement paths call `readAiAllowance`. */
export function cachedAiAllowance(ownershipPeriodId: string): Promise<AiAllowance> {
  return remoteAiAllowance(ownershipPeriodId, new Date().toISOString().slice(0, 7));
}

async function remoteEarlierTurnsOfOpenChat(
  userId: string,
  printerId: string,
  eveSessionId: string,
): Promise<SavedChatTurn[]> {
  "use cache: remote";
  // Turns from sessions before `eveSessionId` are immutable once continued.
  cacheLife({ stale: 60, revalidate: 300, expire: 3600 });
  cacheTag(earlierTurnsTag(eveSessionId));
  return earlierTurnsOfOpenChat({ userId }, printerId, eveSessionId);
}

/** Regional Runtime Cache read for immutable prior-session turns of a continued chat. */
export function cachedEarlierTurnsOfOpenChat(
  actor: { userId: string },
  printerId: string,
  eveSessionId: string,
): Promise<SavedChatTurn[]> {
  return remoteEarlierTurnsOfOpenChat(actor.userId, printerId, eveSessionId);
}
