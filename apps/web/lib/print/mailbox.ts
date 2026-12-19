import { and, asc, eq, exists, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { printJob, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { authenticatedDeviceId } from "@/lib/device-auth";
import { findEligibleOtaUpdate } from "@/lib/firmware-ota";
import { recordCheckIn } from "./check-in";
import { heldByQuietHours } from "./quiet-hours";
import { queueDueReplyDigests } from "@/lib/household/replies";
import { uuidPattern } from "@/lib/uuid";
import { randomSecretPattern } from "@/lib/random-secret-shape";
import { randomSecret, secretHash } from "@/lib/secrets";

// The board's side of printing. It polls for its next job, downloads the bytes under a short
// lease, and acknowledges once USB has accepted every byte. A lost acknowledgment lets the
// lease expire, so the same slip can print twice.

const leaseSeconds = 120;

const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** A job the board may receive now: pending, unexpired, and not leased to a download in progress. */
const deliverableNow = and(
  eq(printJob.state, "pending"),
  gt(printJob.expiresAt, sql`now()`),
  or(isNull(printJob.leaseExpiresAt), lt(printJob.leaseExpiresAt, sql`now()`)),
);

/** Jobs belong to an ownership period. A transferred board's old period is closed, so its jobs never match. */
function openOwnershipPeriodIds(deviceId: string) {
  return database()
    .select({ id: printerOwnership.id })
    .from(printerOwnership)
    .where(and(eq(printerOwnership.deviceId, deviceId), isNull(printerOwnership.closedAt)));
}

async function readBodyField(request: Request, field: string, pattern: RegExp): Promise<string | null> {
  let body;
  try {
    body = await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const value = body?.[field];
  return typeof value === "string" && pattern.test(value) ? value : null;
}

export async function poll(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return empty(401);
  // A reply window closes when the sender's printer first asks for paper after the deadline. The
  // digest it queues goes out on a later poll, so this poll answers without waiting for it.
  after(() => queueDueReplyDigests(deviceId));
  // The console's online status and the offline delivery state read this.
  after(() => recordCheckIn(deviceId));
  const [nextJob] = await database()
    .select({ id: printJob.id })
    .from(printJob)
    .innerJoin(printerOwnership, eq(printerOwnership.id, printJob.ownershipPeriodId))
    .where(
      and(
        eq(printerOwnership.deviceId, deviceId),
        isNull(printerOwnership.closedAt),
        deliverableNow,
        sql`NOT (${heldByQuietHours})`,
      ),
    )
    .orderBy(asc(printJob.createdAt), asc(printJob.id))
    .limit(1);
  if (!nextJob) {
    const update = await findEligibleOtaUpdate(deviceId);
    if (!update) return empty(204);
    return Response.json(
      {
        update: {
          version: update.version,
          build: update.build,
          bytes: update.bytes,
          sha256: update.sha256,
          signature: update.signature,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json({ jobId: nextJob.id }, { headers: { "Cache-Control": "no-store" } });
}

export async function download(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return empty(401);
  const printJobId = await readBodyField(request, "jobId", uuidPattern);
  if (!printJobId) return empty(400);
  const leaseToken = randomSecret();
  const [leasedJob] = await database()
    .update(printJob)
    .set({
      leaseTokenHash: secretHash(leaseToken),
      leaseExpiresAt: sql`now() + make_interval(secs => ${leaseSeconds})`,
    })
    .where(
      and(
        eq(printJob.id, printJobId),
        exists(
          database()
            .select({ found: sql`1` })
            .from(printerOwnership)
            .where(
              and(
                eq(printerOwnership.id, printJob.ownershipPeriodId),
                eq(printerOwnership.deviceId, deviceId),
                isNull(printerOwnership.closedAt),
                sql`NOT (${heldByQuietHours})`,
              ),
            ),
        ),
        deliverableNow,
      ),
    )
    .returning({ escposBytes: printJob.escposBytes });
  if (!leasedJob) return empty(404);
  if (!leasedJob.escposBytes) throw new Error(`Pending print job ${printJobId} has no bytes to send`);
  const byteCount = String(leasedJob.escposBytes.length);
  return new Response(new Uint8Array(leasedJob.escposBytes), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": byteCount,
      "Receipty-Bytes": byteCount,
      "Receipty-Lease": leaseToken,
      "Cache-Control": "no-store, no-transform",
    },
  });
}

export async function acknowledge(request: Request) {
  const deviceId = await authenticatedDeviceId(request);
  if (!deviceId) return empty(401);
  const leaseToken = await readBodyField(request, "lease", randomSecretPattern);
  if (!leaseToken) return empty(400);
  // A repeated acknowledgment of the same lease succeeds again and keeps the first timestamp.
  const [acceptedJob] = await database()
    .update(printJob)
    .set({
      state: "usb_accepted",
      usbAcceptedAt: sql`coalesce(${printJob.usbAcceptedAt}, now())`,
      escposBytes: null,
    })
    .where(
      and(
        eq(printJob.leaseTokenHash, secretHash(leaseToken)),
        inArray(printJob.ownershipPeriodId, openOwnershipPeriodIds(deviceId)),
        inArray(printJob.state, ["pending", "usb_accepted"]),
      ),
    )
    .returning({ id: printJob.id });
  return empty(acceptedJob ? 204 : 404);
}
