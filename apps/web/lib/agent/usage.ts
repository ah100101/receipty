import { and, eq, gte, sql } from "drizzle-orm";
import { aiUsageEvent } from "@/db/schema";
import { database } from "@/lib/database";

// A printer's AI allowance. Each model answer is recorded once with its cost, and the month's
// spend is the sum. The allowance renews on the first of each month, UTC.

/** The operator's monthly allowance per printer, in US dollars. */
export function monthlyAiAllowanceUsd(): number {
  const configured = process.env.RECEIPTY_MONTHLY_AI_ALLOWANCE_USD;
  const allowance = Number(configured);
  if (!configured || !Number.isFinite(allowance) || allowance < 0)
    throw new Error("Set RECEIPTY_MONTHLY_AI_ALLOWANCE_USD to each printer's monthly AI allowance in dollars, for example 5");
  return allowance;
}

/** Records what one model answer cost. A repeated delivery of the same event is counted once. */
export async function recordAiUsage(usage: {
  eventIdempotencyKey: string;
  ownershipPeriodId: string;
  costUsd: number;
}): Promise<void> {
  await database().insert(aiUsageEvent).values(usage).onConflictDoNothing({ target: aiUsageEvent.eventIdempotencyKey });
}

export type AiAllowance = { allowanceUsd: number; spentUsd: number; renewsAt: Date; exhausted: boolean };

export type AllowanceSnapshot = {
  allowanceUsd: number;
  spentUsd: number;
  /** ISO time of the first moment of next month, UTC. */
  renewsAt: string;
  exhausted: boolean;
};

export function serializeAiAllowance(allowance: AiAllowance): AllowanceSnapshot {
  return {
    allowanceUsd: allowance.allowanceUsd,
    spentUsd: allowance.spentUsd,
    renewsAt: allowance.renewsAt.toISOString(),
    exhausted: allowance.exhausted,
  };
}

/** What a printer has spent this month against its allowance. Enforcement paths call this directly. */
export async function readAiAllowance(ownershipPeriodId: string): Promise<AiAllowance> {
  const allowanceUsd = monthlyAiAllowanceUsd();
  const startOfMonth = sql`date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`;
  const [{ spentUsd, renewsAt }] = await database()
    .select({
      spentUsd: sql<number>`coalesce(sum(${aiUsageEvent.costUsd}), 0)`.mapWith(Number),
      renewsAt: sql<Date>`${startOfMonth} + interval '1 month'`.mapWith((value) => new Date(value)),
    })
    .from(aiUsageEvent)
    .where(and(eq(aiUsageEvent.ownershipPeriodId, ownershipPeriodId), gte(aiUsageEvent.recordedAt, startOfMonth)));
  return { allowanceUsd, spentUsd, renewsAt, exhausted: spentUsd >= allowanceUsd };
}
