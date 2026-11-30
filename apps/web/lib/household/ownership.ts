import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { printJob, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";

/**
 * Hands a printer to its next household, after someone held its button for 30 seconds. Closing
 * the open ownership period ends, at once, every member's access, its tokens and agent
 * connections, its groups, its shared lists and its chats with Eve, because each of those checks
 * for an open period. Slips not yet printed are canceled. With no open period it changes nothing,
 * so a board that retries after a lost answer is safe.
 */
export async function closeOwnershipPeriod(deviceId: string): Promise<void> {
  await database().transaction(async (transaction) => {
    const closed = await transaction
      .update(printerOwnership)
      .set({ closedAt: sql`now()` })
      .where(and(eq(printerOwnership.deviceId, deviceId), isNull(printerOwnership.closedAt)))
      .returning({ id: printerOwnership.id });
    if (!closed.length) return;
    await transaction
      .update(printJob)
      .set({ state: "canceled", escposBytes: null })
      .where(and(inArray(printJob.ownershipPeriodId, closed.map((period) => period.id)), eq(printJob.state, "pending")));
  });
}
