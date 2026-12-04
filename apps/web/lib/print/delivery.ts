import { and, desc, eq, exists, isNotNull } from "drizzle-orm";
import { deviceRegistration, printJob, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import { checkedInRecently } from "./check-in";
import type { PrintDocument } from "@receipty/shared/print-document";
import { visibleState, type PrintJobState } from "./jobs";
import { heldByQuietHours, quietHoursEndAt, quietNow } from "./quiet-hours";

/**
 * Where one slip has got to on one printer, for the feed's delivery lines and the console's jobs. The
 * first rule that matches wins: docs/design.md, "Delivery line".
 */
export type Delivery =
  | { state: "printed"; printedAt: Date }
  | { state: "canceled" }
  | { state: "expired" }
  | { state: "offline" }
  | { state: "napping"; quietEndsAt: Date }
  | { state: "waiting" };

/** What deliveryOf needs from a job, beside its id. The query joins print_job, printer_ownership and device_registration. */
export const deliveryColumns = {
  state: visibleState,
  usbAcceptedAt: printJob.usbAcceptedAt,
  heldByQuietHours,
  quietEndsAt: quietHoursEndAt,
  printerOnline: checkedInRecently,
};

export function deliveryOf(job: {
  id: string;
  state: PrintJobState;
  usbAcceptedAt: Date | null;
  heldByQuietHours: boolean;
  quietEndsAt: Date | null;
  printerOnline: boolean;
}): Delivery {
  switch (job.state) {
    case "usb_accepted":
      if (!job.usbAcceptedAt) throw new Error(`Printed job ${job.id} has no print time.`);
      return { state: "printed", printedAt: job.usbAcceptedAt };
    case "canceled":
    case "expired":
      return { state: job.state };
  }
  if (!job.printerOnline) return { state: "offline" };
  if (job.state === "pending" && job.heldByQuietHours) {
    if (!job.quietEndsAt) throw new Error(`Job ${job.id} is held by quiet hours that never end.`);
    return { state: "napping", quietEndsAt: job.quietEndsAt };
  }
  return { state: "waiting" };
}

/** Where one job on the person's printer has got to. Null when it is not there or they are not a member. */
export async function readDeliveryAsMember(
  actor: { userId: string },
  ownershipPeriodId: string,
  printJobId: string,
): Promise<Delivery | null> {
  const [job] = await database()
    .select({ id: printJob.id, ...deliveryColumns })
    .from(printJob)
    .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
    .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
    .where(
      and(
        eq(printJob.id, printJobId),
        eq(printJob.ownershipPeriodId, ownershipPeriodId),
        exists(memberPrinters(actor.userId, ownershipPeriodId)),
      ),
    );
  return job ? deliveryOf(job) : null;
}

const firstLine = (text: string) => text.split("\n")[0];

/**
 * A console row's title: the slip's first heading, or else its first line of text. Group messages
 * start with a heading such as "For Morgan · From Alex".
 */
function slipTitle(document: PrintDocument): string {
  const elements = document.elements.flatMap((element) => ("children" in element ? element.children : [element]));
  for (const element of elements) if (element.type === "heading") return firstLine(element.text);
  for (const element of elements)
    if (element.type === "text" || element.type === "caption" || element.type === "tag") return firstLine(element.text);
  return elements.some((element) => element.type === "photo") ? "Photo" : "Slip";
}

/** The printer's latest jobs and where each has got to, for its members. Claim and invitation slips are left out. */
export async function listRecentPrintJobs(actor: { userId: string }, ownershipPeriodId: string) {
  const jobs = await database()
    .select({ id: printJob.id, document: printJob.document, ...deliveryColumns })
    .from(printJob)
    .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
    .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
    .where(
      and(
        eq(printJob.ownershipPeriodId, ownershipPeriodId),
        isNotNull(printJob.document),
        exists(memberPrinters(actor.userId, ownershipPeriodId)),
      ),
    )
    .orderBy(desc(printJob.createdAt), desc(printJob.id))
    .limit(20);
  return jobs.map((job) => {
    if (!job.document) throw new Error(`Job ${job.id} has no document to title.`);
    return { id: job.id, title: slipTitle(job.document), delivery: deliveryOf(job) };
  });
}

/** The printer itself, for its console. Offline comes first, then napping, as for a slip. */
export type PrinterStatus =
  | { state: "offline"; lastSeenAt: Date | null }
  | { state: "napping"; quietEndsAt: Date }
  | { state: "online"; lastSeenAt: Date };

/** The printer's status for one of its members. Null when the person is not a member of it. */
export async function readPrinterStatus(actor: { userId: string }, ownershipPeriodId: string): Promise<PrinterStatus | null> {
  const [printer] = await database()
    .select({
      lastSeenAt: deviceRegistration.lastSeenAt,
      online: checkedInRecently,
      quietNow,
      quietEndsAt: quietHoursEndAt,
    })
    .from(printerOwnership)
    .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
    .where(and(eq(printerOwnership.id, ownershipPeriodId), exists(memberPrinters(actor.userId, ownershipPeriodId))));
  // Every ownership period belongs to a registered device, so no row means the person is not a member.
  if (!printer) return null;
  if (!printer.online || !printer.lastSeenAt) return { state: "offline", lastSeenAt: printer.lastSeenAt };
  if (printer.quietNow) {
    if (!printer.quietEndsAt) throw new Error(`Printer ${ownershipPeriodId} is quiet without quiet hours.`);
    return { state: "napping", quietEndsAt: printer.quietEndsAt };
  }
  return { state: "online", lastSeenAt: printer.lastSeenAt };
}
