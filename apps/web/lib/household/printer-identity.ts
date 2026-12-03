// What makes a printer recognizable, and when it is quiet. This file has no server imports,
// so forms in the browser and the data functions on the server share its rules.

export const printerColors = ["blue", "amber", "green", "violet", "teal", "rose", "olive", "slate"] as const;
export const printerIcons = ["pip", "biscuit", "lantern", "fig", "folio", "leaf"] as const;
export const maximumPrinterNameCharacters = 48;
export const maximumVoiceCharacters = 280;

/** Names Shuffle suggests, and that a new printer starts with. All lowercase, like saved names. */
export const printerNameIdeas = [
  "thimble",
  "cricket",
  "pocket",
  "dumpling",
  "wiggle",
  "sparrow",
  "goose",
  "tater",
  "inkling",
  "marzipan",
  "crumb",
  "pepper",
  "tulip",
  "puddle",
  "walnut",
  "postie",
  "bramble",
  "doodle",
  "peach",
  "waffle",
  "miso",
  "otto",
  "hazel",
  "pickles",
  "sprout",
  "clover",
  "sunday",
  "midge",
  "turnip",
  "juno",
  ...["paper", "honey", "pocket", "little"].flatMap((word) =>
    ["wren", "fox", "bee", "moth", "finch"].map((animal) => word + " " + animal),
  ),
];

/** A printer's name as it is saved and printed: trimmed and lowercase. */
export const normalizedPrinterName = (typedName: string) => typedName.trim().toLowerCase();

export type PrinterIdentity = {
  name: string;
  icon: (typeof printerIcons)[number];
  color: (typeof printerColors)[number];
  /** How the built-in agent speaks as this printer. */
  voice: string;
};

/** A daily range of local time during which slips wait. `end` before `start` runs overnight. Times are HH:MM. */
export type QuietHours = { start: string; end: string; timeZone: string };

const clockTimePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Whether this runtime knows the IANA time zone, such as "America/Chicago". */
export function validTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

export function validQuietHours(quietHours: QuietHours): boolean {
  if (!clockTimePattern.test(quietHours.start) || !clockTimePattern.test(quietHours.end)) return false;
  if (quietHours.start === quietHours.end) return false;
  return validTimeZone(quietHours.timeZone);
}

/** "22:00" as "10:00 PM". */
export function clockTimeLabel(clockTime: string): string {
  const [hour, minute] = clockTime.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

/** "America/Chicago" as "Chicago time". */
export function timeZoneLabel(timeZone: string): string {
  return timeZone.split("/").at(-1)!.replaceAll("_", " ") + " time";
}
