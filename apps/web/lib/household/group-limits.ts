// Limits shared by the group forms in the browser and the checks on the server.

export const maximumGroupNameCharacters = 60;
/** How long a printed group invite works. The invite form offers these. */
export const groupInviteLifetimeDays = [60, 14, 1] as const;

/** The name to save, trimmed, or null when it is empty or too long. */
export function cleanGroupName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && name.length <= maximumGroupNameCharacters ? name : null;
}
