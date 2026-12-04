// What makes a printer recognizable, and when it is quiet. This file has no server imports,
// so forms in the browser and the data functions on the server share its rules.

export const printerColors = ["blue", "amber", "green", "violet", "teal", "rose", "olive", "slate"] as const;
export const printerIcons = ["pip", "biscuit", "lantern", "fig", "folio", "leaf"] as const;
/** Receipty's mark, a slip, as an SVG path on a 7 by 7 grid. */
export const appMarkPath = "M0 0h7v6H0zM1 1h5v1H1zM1 3h3v1H1zM0 6h1v1H0zM2 6h1v1H2zM4 6h1v1H4zM6 6h1v1H6z";
/** Each icon as an SVG path on an 8 by 8 grid. Screens draw it in the printer's colour, and paper in black. */
export const printerIconPaths: Record<(typeof printerIcons)[number], string> = {
  pip: "M1 2h6v4H1zM2 1h1v1H2zm3 0h1v1H5zM2 6h1v1H2zm3 0h1v1H5zM2 3v1h1V3zm3 0v1h1V3z",
  biscuit: "M2 1h4v1h1v4H6v1H2V6H1V2h1zM2 3v1h1V3zm2-1v1h1V2zm1 3v1h1V5z",
  lantern: "M3 0h2v1h1v1H2V1h1zM1 3h6v1H6v2h1v1H1V6h1V4H1zm2 1v2h2V4z",
  fig: "M4 0h2v1H5v2h1v1h1v2H6v1H2V6H1V4h1V3h2zM3 4v1h1V4z",
  folio: "M1 1h3v1h1V1h2v6H5V6H3v1H1z",
  leaf: "M5 1h2v3H6v1H5v1H3v1H1V5h1V3h1V2h2z",
};
export const maximumPrinterNameCharacters = 48;
export const maximumVoiceCharacters = 280;
export const defaultPrinterVoice = "Thoughtful, nice, but very sarcastic.";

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
