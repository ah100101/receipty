import { and, eq, isNull } from "drizzle-orm";
import { printerMember as membership, printerOwnership as period } from "@/db/schema";
import { database } from "@/lib/database";

/** The printers a person belongs to now. Pass a printer to ask about that one only. */
export function memberPrinters(userId: string, periodId?: string) {
  return database()
    .select({ id: period.id, name: period.name, icon: period.icon, color: period.color, voice: period.voice })
    .from(period)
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
