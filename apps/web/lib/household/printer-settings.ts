import { and, eq, exists } from "drizzle-orm";
import { printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { fullModeEnabled } from "@/lib/environment";
import { unprintableTextRefusal } from "@/lib/print/render";
import { memberPrinters } from "./membership";
import {
  maximumPrinterNameCharacters,
  maximumVoiceCharacters,
  normalizedPrinterName,
  printerColors,
  printerIcons,
  validQuietHours,
  type PrinterIdentity,
  type QuietHours,
} from "@receipty/shared/printer-identity";

// A printer's shared settings. Every member of the printer may read and change them.

export type PrinterSettings = PrinterIdentity & { id: string; quietHours: QuietHours | null };

/** The printer's settings, or null when the person is not a member of it. */
export async function readPrinterSettings(
  actor: { userId: string },
  ownershipPeriodId: string,
): Promise<PrinterSettings | null> {
  const [printer] = await database()
    .select({
      id: printerOwnership.id,
      name: printerOwnership.name,
      icon: printerOwnership.icon,
      color: printerOwnership.color,
      voice: printerOwnership.voice,
      quietStart: printerOwnership.quietStart,
      quietEnd: printerOwnership.quietEnd,
      timeZone: printerOwnership.timeZone,
    })
    .from(printerOwnership)
    .where(and(eq(printerOwnership.id, ownershipPeriodId), exists(memberPrinters(actor.userId, ownershipPeriodId))));
  if (!printer) return null;
  if (!printerIcons.includes(printer.icon) || !printerColors.includes(printer.color))
    throw new Error(`Printer ${printer.id} has icon "${printer.icon}" and colour "${printer.color}", which the app does not know.`);
  const { quietStart, quietEnd, timeZone, ...identity } = printer;
  return {
    ...identity,
    // Postgres returns a time as HH:MM:SS.
    quietHours: quietStart && quietEnd && timeZone ? { start: quietStart.slice(0, 5), end: quietEnd.slice(0, 5), timeZone } : null,
  };
}

function updateAsMember(actor: { userId: string }, ownershipPeriodId: string, changes: Partial<typeof printerOwnership.$inferInsert>) {
  return database()
    .update(printerOwnership)
    .set(changes)
    .where(and(eq(printerOwnership.id, ownershipPeriodId), exists(memberPrinters(actor.userId, ownershipPeriodId))))
    .returning({ id: printerOwnership.id });
}

/**
 * Saves the printer's name, icon, colour and voice. Null when saved. Otherwise why not: the printer
 * cannot print the name, the person is not a member, or a value is not allowed.
 */
export async function savePrinterIdentity(
  actor: { userId: string },
  ownershipPeriodId: string,
  identity: PrinterIdentity,
): Promise<{ reason: string } | null> {
  const notSaved = { reason: "Could not save this printer." };
  const name = normalizedPrinterName(identity.name);
  const voice = identity.voice.trim();
  if (
    !name ||
    name.length > maximumPrinterNameCharacters ||
    voice.length > maximumVoiceCharacters ||
    !printerIcons.includes(identity.icon) ||
    !printerColors.includes(identity.color)
  )
    return notSaved;
  const refusal = await unprintableTextRefusal(name, "this name");
  if (refusal) return refusal;
  const saved = await updateAsMember(actor, ownershipPeriodId, {
    name,
    icon: identity.icon,
    color: identity.color,
    // In service mode there is no built-in agent, so leave any stored voice untouched.
    ...(fullModeEnabled() ? { voice } : {}),
  });
  return saved.length === 1 ? null : { reason: "You are no longer at this printer. Reload the page to see your printers." };
}

/** Sets the printer's quiet hours, or clears them with null. Null when saved. Otherwise why not. */
export async function saveQuietHours(
  actor: { userId: string },
  ownershipPeriodId: string,
  quietHours: QuietHours | null,
): Promise<{ reason: string } | null> {
  if (quietHours && quietHours.start === quietHours.end) return { reason: "Quiet hours start and end at the same time. Choose a different end time." };
  if (quietHours && !validQuietHours(quietHours)) return { reason: "These quiet hours are not valid." };
  const saved = await updateAsMember(actor, ownershipPeriodId, {
    quietStart: quietHours?.start ?? null,
    quietEnd: quietHours?.end ?? null,
    timeZone: quietHours?.timeZone ?? null,
  });
  return saved.length === 1 ? null : { reason: "You no longer have access to this printer." };
}
