import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { printJob, printerOwnership } from "../../db/schema.ts";
import { database, type DatabaseTransaction } from "../database.ts";
import { defaultPrinterVoice, printerColors, printerIcons, printerNameIdeas } from "@receipty/shared/printer-identity";

const randomChoice = <Choice>(choices: readonly Choice[]) => choices[Math.floor(Math.random() * choices.length)];

/**
 * Starts a printer's ownership period with a generated name, icon and colour, so its welcome says
 * "Meet pebble". The name is one no open printer uses, or once all are taken, one with a number added.
 */
export async function openOwnershipPeriod(transaction: DatabaseTransaction, deviceId: string) {
  const openPrinters = await transaction
    .select({ name: printerOwnership.name })
    .from(printerOwnership)
    .where(isNull(printerOwnership.closedAt));
  const namesInUse = new Set(openPrinters.map((printer) => printer.name));
  const unusedNames = printerNameIdeas.filter((name) => !namesInUse.has(name));
  let name = randomChoice(unusedNames.length ? unusedNames : printerNameIdeas);
  if (!unusedNames.length) {
    let number = 2;
    while (namesInUse.has(`${name} ${number}`)) number++;
    name = `${name} ${number}`;
  }
  const [period] = await transaction
    .insert(printerOwnership)
    .values({
      deviceId,
      name,
      icon: randomChoice(printerIcons),
      color: randomChoice(printerColors),
      voice: defaultPrinterVoice,
    })
    .returning();
  return period;
}

/**
 * Hands a printer to its next household, after someone held its button for 30 seconds. Closing
 * the open ownership period ends, at once, every member's access, its tokens and agent
 * connections, its groups, its shared lists and its chats with Eve, because each of those checks
 * for an open period. Slips not yet printed are canceled. With no open period it changes nothing,
 * so a board that retries after a lost answer is safe.
 */
export async function closeOwnershipPeriod(deviceId: string): Promise<string[]> {
  return database().transaction((transaction) => closeOwnershipPeriods(transaction, [deviceId]));
}

/** Closes these boards' open ownership periods inside the caller's transaction, returning the closed period IDs. */
export async function closeOwnershipPeriods(transaction: DatabaseTransaction, deviceIds: string[]): Promise<string[]> {
  if (!deviceIds.length) return [];
  const closed = await transaction
    .update(printerOwnership)
    .set({ closedAt: sql`now()` })
    .where(and(inArray(printerOwnership.deviceId, deviceIds), isNull(printerOwnership.closedAt)))
    .returning({ id: printerOwnership.id });
  const closedIds = closed.map((period) => period.id);
  if (!closedIds.length) return [];
  await transaction
    .update(printJob)
    .set({ state: "canceled", escposBytes: null })
    .where(and(inArray(printJob.ownershipPeriodId, closedIds), eq(printJob.state, "pending")));
  return closedIds;
}
