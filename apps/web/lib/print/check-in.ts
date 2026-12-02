import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { deviceRegistration } from "@/db/schema";
import { database } from "@/lib/database";

// A board polls every 5 seconds while idle (firmware/src/device_auth.cpp), so three minutes without a
// check-in means it is offline.

/** Records that the board asked for paper. Writes at most once a minute, though the board polls every 5 seconds. */
export async function recordCheckIn(deviceId: string) {
  await database()
    .update(deviceRegistration)
    .set({ lastSeenAt: sql`now()` })
    .where(
      and(
        eq(deviceRegistration.deviceId, deviceId),
        or(isNull(deviceRegistration.lastSeenAt), lt(deviceRegistration.lastSeenAt, sql`now() - interval '1 minute'`)),
      ),
    );
}

/** Whether the board checked in recently enough to count as online. Needs device_registration in the query. */
export const checkedInRecently = sql<boolean>`coalesce(${deviceRegistration.lastSeenAt} > now() - interval '3 minutes', false)`;
