import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";
import { earlierTurnsOfOpenChat, type SavedChatTurn } from "@/lib/agent/chats";
import { readAiAllowance, type AiAllowance } from "@/lib/agent/usage";
import { aiAllowanceTag, earlierTurnsTag, memberPrintersTag, printerTag } from "@/lib/cache-tags";
import { memberPrinters } from "@/lib/household/membership";

// Regional Vercel Runtime Cache (`"use cache: remote"`) wrappers for read-only RSC rendering.
// Domain modules stay free of Next.js cache imports so CLI scripts, Node tests and write/enforcement
// paths always talk directly to Postgres. Callers must authenticate outside and pass primitive IDs.

async function remoteMemberPrinters(userId: string) {
  "use cache: remote";
  // Short expiry keeps out-of-band CLI revocations (scripts/device-admin.ts) bounded.
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
  cacheTag(memberPrintersTag(userId));
  const printers = await memberPrinters(userId);
  for (const printer of printers) cacheTag(printerTag(printer.id));
  return printers;
}

/** Per-request and regional Runtime Cache list of the printers a person belongs to now, for RSC reads. */
export const cachedMemberPrinters = cache(async (userId: string) => remoteMemberPrinters(userId));

/** Per-request and regional Runtime Cache membership lookup for one printer, for RSC reads. */
export async function cachedMemberPrinter(userId: string, periodId: string) {
  return (await cachedMemberPrinters(userId)).find((printer) => printer.id === periodId);
}

async function remoteAiAllowance(ownershipPeriodId: string, utcMonthKey: string): Promise<AiAllowance> {
  "use cache: remote";
  // Keyed with UTC YYYY-MM (and passed into cacheTag so the compiler retains it in the cache key)
  // so month rollover at 00:00 UTC misses last month's entry immediately.
  cacheLife({ stale: 30, revalidate: 60, expire: 300 });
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
