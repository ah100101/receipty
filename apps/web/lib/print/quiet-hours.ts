import { sql } from "drizzle-orm";
import { printJob, printerOwnership } from "@/db/schema";

// Quiet hours in SQL, for queries that join printer_ownership. Times are the printer's local time,
// and an end before the start is the next day.

const printerLocalNow = sql`(now() AT TIME ZONE ${printerOwnership.timeZone})`;
const printerLocalTime = sql`${printerLocalNow}::time`;

/** Whether the printer is in its quiet hours now. */
export const quietNow = sql<boolean>`(${printerOwnership.quietStart} IS NOT NULL AND CASE
  WHEN ${printerOwnership.quietStart} < ${printerOwnership.quietEnd}
    THEN ${printerLocalTime} >= ${printerOwnership.quietStart} AND ${printerLocalTime} < ${printerOwnership.quietEnd}
  ELSE ${printerLocalTime} >= ${printerOwnership.quietStart} OR ${printerLocalTime} < ${printerOwnership.quietEnd} END)`;

/**
 * During a printer's quiet hours, slips that carry a document wait. A claim or invitation slip has
 * none and prints at once, because someone standing at the printer just asked for it.
 */
export const heldByQuietHours = sql<boolean>`(${printJob.document} IS NOT NULL AND ${quietNow})`;

/**
 * The next end of the printer's quiet hours, as an instant, so a screen can show it in the viewer's
 * own time zone. Null for a printer without quiet hours.
 */
export const quietHoursEndAt = sql<Date | null>`CASE WHEN ${printerOwnership.quietEnd} IS NULL THEN NULL ELSE
  (${printerLocalNow}::date + ${printerOwnership.quietEnd}
    + CASE WHEN ${printerLocalTime} < ${printerOwnership.quietEnd} THEN interval '0 days' ELSE interval '1 day' END)
  AT TIME ZONE ${printerOwnership.timeZone} END`.mapWith((value: string | null) => (value === null ? null : new Date(value)));
