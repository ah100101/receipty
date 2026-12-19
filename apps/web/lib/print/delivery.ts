import { and, count, desc, eq, exists, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { deviceRegistration, firmwareRelease, keepsake, message, printJob, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { selectEligibleOtaRelease } from "@/lib/firmware-ota";
import { memberPrinters } from "@/lib/household/membership";
import { checkedInRecently } from "./check-in";
import type { PrintDocument } from "@receipty/shared/print-document";
import {
  isCallerAuthorized,
  sanitizePrintDocumentForRead,
  serializeJobView,
  visibleState,
  type PrintCaller,
  type PrintJobState,
} from "./jobs";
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
  const firstMeter = elements.find((element) => element.type === "meter" && element.label);
  if (firstMeter && firstMeter.type === "meter" && firstMeter.label) return firstLine(firstMeter.label);
  const firstImage = elements.find((element) => element.type === "image");
  if (firstImage) return firstLine(firstImage.alt);
  return elements.some((element) => element.type === "photo") ? "Photo" : "Receipt";
}

export type PrinterPrintJobSummary = {
  id: string;
  title: string;
  state: PrintJobState;
  delivery: Delivery;
  createdAt: Date;
  expiresAt: Date;
  usbAcceptedAt: Date | null;
};

export type PrinterPrintJobDetail = PrinterPrintJobSummary & {
  document: Record<string, unknown>;
};

export type ReadPrinterPrintJobResult =
  | { outcome: "found"; job: PrinterPrintJobDetail }
  | { outcome: "not_found" }
  | { outcome: "unauthorized" };

/**
 * Which print jobs a caller may list or inspect:
 * - External grants (OAuth MCP): only jobs created by that grant.
 * - Household members (Eve): their own direct prints plus group slips on this printer they are allowed
 *   to read (excluding housemates' private 1-on-1 DMs and private Eve/personal prints).
 * Claim/invitation slips (`document IS NULL`) and deleted keepsakes are always excluded.
 */
function visibleJobsForCaller(caller: PrintCaller) {
  const keepsakeNotDeleted = or(
    isNull(printJob.keepsakeId),
    exists(
      database()
        .select({ found: sql`1` })
        .from(keepsake)
        .where(and(eq(keepsake.id, printJob.keepsakeId), isNull(keepsake.deletedAt))),
    ),
  );
  const callerScope = caller.printerGrantId
    ? eq(printJob.printerGrantId, caller.printerGrantId)
    : or(
        and(isNull(printJob.messageId), eq(printJob.submittedByUserId, caller.userId)),
        and(
          isNotNull(printJob.messageId),
          exists(
            database()
              .select({ found: sql`1` })
              .from(message)
              .where(
                and(
                  eq(message.id, printJob.messageId),
                  or(
                    ne(message.audience, "person"),
                    eq(message.senderUserId, caller.userId),
                    eq(message.addressedToUserId, caller.userId),
                  ),
                ),
              ),
          ),
        ),
      );
  return and(
    eq(printJob.ownershipPeriodId, caller.ownershipPeriodId),
    isNotNull(printJob.document),
    keepsakeNotDeleted,
    callerScope,
  );
}

/**
 * Recent jobs visible to this caller, newest first, for MCP tools and the built-in agent.
 * Null when the caller is no longer authorized for this printer.
 */
export async function listPrinterPrintJobs(
  caller: PrintCaller,
  options?: { limit?: number; state?: PrintJobState },
): Promise<PrinterPrintJobSummary[] | null> {
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 50);
  return database().transaction(async (tx) => {
    if (!(await isCallerAuthorized(tx, caller))) return null;
    const jobs = await tx
      .select({
        id: printJob.id,
        document: printJob.document,
        createdAt: printJob.createdAt,
        expiresAt: printJob.expiresAt,
        ...deliveryColumns,
      })
      .from(printJob)
      .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
      .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
      .where(and(visibleJobsForCaller(caller), options?.state ? eq(visibleState, options.state) : undefined))
      .orderBy(desc(printJob.createdAt), desc(printJob.id))
      .limit(limit);
    return jobs.map((job) => {
      if (!job.document) throw new Error(`Job ${job.id} has no document to title.`);
      return {
        id: job.id,
        title: slipTitle(job.document),
        state: job.state,
        delivery: deliveryOf(job),
        createdAt: job.createdAt,
        expiresAt: job.expiresAt,
        usbAcceptedAt: job.usbAcceptedAt,
      };
    });
  });
}

/** One visible job with its delivery state and sanitized slip document (no `#secret` QR fragments or others' hidden text). */
export async function readPrinterPrintJob(caller: PrintCaller, printJobId: string): Promise<ReadPrinterPrintJobResult> {
  return database().transaction(async (tx) => {
    if (!(await isCallerAuthorized(tx, caller))) return { outcome: "unauthorized" };
    const [job] = await tx
      .select({
        id: printJob.id,
        document: printJob.document,
        submittedByUserId: printJob.submittedByUserId,
        createdAt: printJob.createdAt,
        expiresAt: printJob.expiresAt,
        ...deliveryColumns,
      })
      .from(printJob)
      .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
      .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
      .where(and(eq(printJob.id, printJobId), visibleJobsForCaller(caller)));
    if (!job) return { outcome: "not_found" };
    if (!job.document) throw new Error(`Job ${job.id} has no document.`);
    return {
      outcome: "found",
      job: {
        id: job.id,
        title: slipTitle(job.document),
        state: job.state,
        delivery: deliveryOf(job),
        createdAt: job.createdAt,
        expiresAt: job.expiresAt,
        usbAcceptedAt: job.usbAcceptedAt,
        document: sanitizePrintDocumentForRead(job.document, {
          canRevealHidden: job.submittedByUserId === caller.userId,
        }),
      },
    };
  });
}

/** The printer's latest jobs and where each has got to, for its members' console. Claim and invitation slips are left out. */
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
  | { state: "napping"; lastSeenAt: Date; quietEndsAt: Date }
  | { state: "online"; lastSeenAt: Date };

function printerStatusOf(
  ownershipPeriodId: string,
  printer: { lastSeenAt: Date | null; online: boolean; quietNow: boolean; quietEndsAt: Date | null },
): PrinterStatus {
  if (!printer.online || !printer.lastSeenAt) return { state: "offline", lastSeenAt: printer.lastSeenAt };
  if (printer.quietNow) {
    if (!printer.quietEndsAt) throw new Error(`Printer ${ownershipPeriodId} is quiet without quiet hours.`);
    return { state: "napping", lastSeenAt: printer.lastSeenAt, quietEndsAt: printer.quietEndsAt };
  }
  return { state: "online", lastSeenAt: printer.lastSeenAt };
}

function serializeDelivery(delivery: Delivery) {
  return {
    delivery: delivery.state,
    quietEndsAt: delivery.state === "napping" ? delivery.quietEndsAt.toISOString() : null,
  };
}

export function serializeJobSummary(job: PrinterPrintJobSummary) {
  return {
    ...serializeJobView(job),
    title: job.title,
    ...serializeDelivery(job.delivery),
  };
}

export function serializeJobDetail(job: PrinterPrintJobDetail) {
  return {
    ...serializeJobSummary(job),
    document: job.document,
  };
}

export function serializePrinterStatus(status: PrinterStatus, pendingJobCount: number) {
  return {
    state: status.state,
    lastSeenAt: status.lastSeenAt?.toISOString() ?? null,
    quietEndsAt: status.state === "napping" ? status.quietEndsAt.toISOString() : null,
    pendingJobCount,
  };
}

/** Console-only firmware metadata. Kept out of MCP/Eve `PrinterStatus` payloads. */
export type PrinterConsoleStatus = {
  status: PrinterStatus;
  firmware: { version: string; queuedVersion: string | null } | null;
};

/** The printer's status and quiet firmware version for its members' console. Null when the person is not a member. */
export async function readPrinterConsoleStatus(
  actor: { userId: string },
  ownershipPeriodId: string,
): Promise<PrinterConsoleStatus | null> {
  const [printer] = await database()
    .select({
      lastSeenAt: deviceRegistration.lastSeenAt,
      online: checkedInRecently,
      quietNow,
      quietEndsAt: quietHoursEndAt,
      firmwareVersion: deviceRegistration.firmwareVersion,
      firmwareBuild: deviceRegistration.firmwareBuild,
      lastFailedFirmwareBuild: deviceRegistration.lastFailedFirmwareBuild,
      targetFirmwareVersion: deviceRegistration.targetFirmwareVersion,
    })
    .from(printerOwnership)
    .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
    .where(and(eq(printerOwnership.id, ownershipPeriodId), exists(memberPrinters(actor.userId, ownershipPeriodId))));
  if (!printer) return null;
  const status = printerStatusOf(ownershipPeriodId, printer);
  if (!printer.firmwareVersion || printer.firmwareBuild === null) {
    return { status, firmware: null };
  }
  const [targetRows, activeRows] = await Promise.all([
    printer.targetFirmwareVersion
      ? database()
          .select({ version: firmwareRelease.version, build: firmwareRelease.build })
          .from(firmwareRelease)
          .where(eq(firmwareRelease.version, printer.targetFirmwareVersion))
      : Promise.resolve([]),
    database()
      .select({ version: firmwareRelease.version, build: firmwareRelease.build })
      .from(firmwareRelease)
      .where(eq(firmwareRelease.active, true))
      .limit(1),
  ]);
  const queued = selectEligibleOtaRelease({
    firmwareBuild: printer.firmwareBuild,
    lastFailedFirmwareBuild: printer.lastFailedFirmwareBuild,
    targetRelease: targetRows[0] ?? null,
    activeRelease: activeRows[0] ?? null,
  });
  return {
    status,
    firmware: {
      version: printer.firmwareVersion,
      queuedVersion: queued?.version ?? null,
    },
  };
}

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
  return printer ? printerStatusOf(ownershipPeriodId, printer) : null;
}

/** The printer's status alongside how many caller-visible pending slips are waiting. Null when unauthorized. */
export async function readPrinterQueueStatus(
  caller: PrintCaller,
): Promise<{ status: PrinterStatus; pendingJobCount: number } | null> {
  return database().transaction(async (tx) => {
    if (!(await isCallerAuthorized(tx, caller))) return null;
    const [printer] = await tx
      .select({
        lastSeenAt: deviceRegistration.lastSeenAt,
        online: checkedInRecently,
        quietNow,
        quietEndsAt: quietHoursEndAt,
      })
      .from(printerOwnership)
      .innerJoin(deviceRegistration, eq(deviceRegistration.deviceId, printerOwnership.deviceId))
      .where(eq(printerOwnership.id, caller.ownershipPeriodId));
    if (!printer) return null;
    const status = printerStatusOf(caller.ownershipPeriodId, printer);
    const [pendingRow] = await tx
      .select({ pendingJobCount: count() })
      .from(printJob)
      .where(and(visibleJobsForCaller(caller), eq(visibleState, "pending")));
    return { status, pendingJobCount: pendingRow?.pendingJobCount ?? 0 };
  });
}
