// A person's display name, as the claim and account forms take it and the server checks it.

export const maximumDisplayNameCharacters = 80;

/** The name to save, trimmed, or null when it is empty or too long. */
export function cleanDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && name.length <= maximumDisplayNameCharacters ? name : null;
}
