import { and, eq, inArray } from "drizzle-orm";
import { printJob } from "@/db/schema";
import type { DatabaseTransaction } from "@/lib/database";

/** Stops slips the printer has not taken yet. A slip that already reached USB keeps its state. */
export async function cancelPendingPrintJobs(transaction: DatabaseTransaction, printJobIds: string[]) {
  if (!printJobIds.length) return;
  await transaction
    .update(printJob)
    .set({ state: "canceled", escposBytes: null })
    .where(and(inArray(printJob.id, printJobIds), eq(printJob.state, "pending")));
}
