// Single source of truth for Next.js `"use cache: remote"` (Vercel Runtime Cache) tags.
// Kept free of Next.js imports so domain helpers and scripts can share the same tag builders.

export function memberPrintersTag(userId: string): string {
  return `member-printers:${userId}`;
}

export function printerTag(ownershipPeriodId: string): string {
  return `printer:${ownershipPeriodId}`;
}

export function groupTag(groupId: string): string {
  return `group:${groupId}`;
}

export function userProfileTag(userId: string): string {
  return `user-profile:${userId}`;
}

export function aiAllowanceTag(ownershipPeriodId: string): string {
  return `ai-allowance:${ownershipPeriodId}`;
}

export function earlierTurnsTag(eveSessionId: string): string {
  return `earlier-turns:${eveSessionId}`;
}
