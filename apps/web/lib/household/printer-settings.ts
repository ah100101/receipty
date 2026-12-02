import { and, eq, exists } from "drizzle-orm";
import { printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { memberPrinters } from "./membership";
import {
  maximumPrinterNameCharacters,
  maximumVoiceCharacters,
  printerColors,
  printerIcons,
  validQuietHours,
  type PrinterIdentity,
  type QuietHours,
} from "./printer-identity";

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
  const { quietStart, quietEnd, timeZone, ...identity } = printer;
  return {
    ...(identity as PrinterIdentity & { id: string }),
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

/** Saves the printer's name, icon, colour and voice. False when the person is not a member or a value is not allowed. */
export async function savePrinterIdentity(
  actor: { userId: string },
  ownershipPeriodId: string,
  identity: PrinterIdentity,
): Promise<boolean> {
  const name = identity.name.trim().toLowerCase();
  const voice = identity.voice.trim();
  if (
    !name ||
    name.length > maximumPrinterNameCharacters ||
    voice.length > maximumVoiceCharacters ||
    !printerIcons.includes(identity.icon) ||
    !printerColors.includes(identity.color)
  )
    return false;
  const saved = await updateAsMember(actor, ownershipPeriodId, { name, icon: identity.icon, color: identity.color, voice });
  return saved.length === 1;
}

/** Sets the printer's quiet hours, or clears them with null. False when the person is not a member or the range is not valid. */
export async function saveQuietHours(
  actor: { userId: string },
  ownershipPeriodId: string,
  quietHours: QuietHours | null,
): Promise<boolean> {
  if (quietHours && !validQuietHours(quietHours)) return false;
  const saved = await updateAsMember(actor, ownershipPeriodId, {
    quietStart: quietHours?.start ?? null,
    quietEnd: quietHours?.end ?? null,
    timeZone: quietHours?.timeZone ?? null,
  });
  return saved.length === 1;
}
