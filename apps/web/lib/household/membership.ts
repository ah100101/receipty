import { cache } from "react";
import { and, eq, isNull } from "drizzle-orm";
import {
  deviceRegistration as device,
  householdUser as user,
  printerMember as membership,
  printerOwnership as period,
} from "@/db/schema";
import { database } from "@/lib/database";

/** The printers a person belongs to now. Pass a printer to ask about that one only. */
export function memberPrinters(userId: string, periodId?: string) {
  return database()
    .select({ id: period.id, name: period.name, icon: period.icon, color: period.color, voice: period.voice })
    .from(period)
    .innerJoin(device, and(eq(device.deviceId, period.deviceId), isNull(device.revokedAt)))
    .innerJoin(membership, eq(membership.periodId, period.id))
    .where(
      and(
        eq(membership.userId, userId),
        isNull(period.closedAt),
        periodId ? eq(period.id, periodId) : undefined,
      ),
    )
    .orderBy(period.name, period.id);
}

/** Per-request cached list of the printers a person belongs to now, for RSC reads. */
export const cachedMemberPrinters = cache(async (userId: string) => memberPrinters(userId));

/** Per-request cached membership lookup for one printer, for RSC reads. */
export async function cachedMemberPrinter(userId: string, periodId: string) {
  return (await cachedMemberPrinters(userId)).find((printer) => printer.id === periodId);
}

/** The people at one of the person's printers, by name. Null when they are not at it. */
export async function listPrinterMembers(actor: { userId: string }, periodId: string) {
  const members = await database()
    .select({ id: user.id, name: user.name, photoMediaId: user.image })
    .from(membership)
    .innerJoin(period, and(eq(period.id, membership.periodId), isNull(period.closedAt)))
    .innerJoin(device, and(eq(device.deviceId, period.deviceId), isNull(device.revokedAt)))
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.periodId, periodId))
    .orderBy(user.name);
  return members.some((member) => member.id === actor.userId) ? members : null;
}
