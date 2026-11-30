import { and, desc, eq, exists, inArray, isNotNull, sql } from "drizzle-orm";
import { householdUser, printJob, printerGrant } from "@/db/schema";
import { database, type DatabaseTransaction } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import type { PrinterGrantAuthority } from "./grants";

export type PrintJobState = "pending" | "sending" | "usb_accepted" | "expired" | "canceled";

/** What a caller sees. A pending job reads as expired once its time is up, and as sending while the board holds a lease. */
export const visibleState = sql<PrintJobState>`CASE
  WHEN ${printJob.state} <> 'pending' THEN ${printJob.state}
  WHEN ${printJob.expiresAt} <= now() THEN 'expired'
  WHEN ${printJob.leaseExpiresAt} > now() THEN 'sending'
  ELSE 'pending' END`;

/** The columns every caller-facing read of a job selects. */
export const printJobView = {
  id: printJob.id,
  state: visibleState,
  createdAt: printJob.createdAt,
  expiresAt: printJob.expiresAt,
  usbAcceptedAt: printJob.usbAcceptedAt,
};
export type PrintJobView = {
  id: string;
  state: PrintJobState;
  createdAt: Date;
  expiresAt: Date;
  usbAcceptedAt: Date | null;
};

/** A job is readable only through the grant that created it. */
export async function readPrintJob(authority: PrinterGrantAuthority, printJobId: string): Promise<PrintJobView | null> {
  const [job] = await database()
    .select(printJobView)
    .from(printJob)
    .where(and(eq(printJob.id, printJobId), eq(printJob.printerGrantId, authority.printerGrantId)));
  return job ?? null;
}

/** A job on one of the person's own printers. Null when it is not there or they are not a member. */
export async function readPrintJobAsMember(
  actor: { userId: string },
  ownershipPeriodId: string,
  printJobId: string,
): Promise<PrintJobView | null> {
  const [job] = await database()
    .select(printJobView)
    .from(printJob)
    .where(
      and(
        eq(printJob.id, printJobId),
        eq(printJob.ownershipPeriodId, ownershipPeriodId),
        exists(memberPrinters(actor.userId, ownershipPeriodId)),
      ),
    );
  return job ?? null;
}

/** The printer's latest jobs, for its members. Claim and invitation slips are left out. */
export function listRecentPrintJobs(actor: { userId: string }, ownershipPeriodId: string) {
  return database()
    .select({ ...printJobView, submittedByName: householdUser.name, connectionLabel: printerGrant.displayLabel })
    .from(printJob)
    .leftJoin(householdUser, eq(householdUser.id, printJob.submittedByUserId))
    .leftJoin(printerGrant, eq(printerGrant.id, printJob.printerGrantId))
    .where(
      and(
        eq(printJob.ownershipPeriodId, ownershipPeriodId),
        isNotNull(printJob.document),
        exists(memberPrinters(actor.userId, ownershipPeriodId)),
      ),
    )
    .orderBy(desc(printJob.createdAt), desc(printJob.id))
    .limit(20);
}

/** Stops slips the printer has not taken yet. A slip that already reached USB keeps its state. */
export async function cancelPendingPrintJobs(transaction: DatabaseTransaction, printJobIds: string[]) {
  if (!printJobIds.length) return;
  await transaction
    .update(printJob)
    .set({ state: "canceled", escposBytes: null })
    .where(and(inArray(printJob.id, printJobIds), eq(printJob.state, "pending")));
}
