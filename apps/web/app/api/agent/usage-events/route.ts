import { revalidateTag } from "next/cache";
import { z } from "zod";
import { readAgentServiceRequest } from "@/lib/agent/http";
import { recordAiUsage } from "@/lib/agent/usage";
import { aiAllowanceTag } from "@/lib/cache-tags";

const usageEventSchema = z.object({
  eventIdempotencyKey: z.string().min(1).max(500),
  ownershipPeriodId: z.uuid(),
  costUsd: z.number().nonnegative(),
});

/** Records what one model answer cost against a printer's monthly allowance. */
export async function POST(request: Request) {
  const usageEvent = await readAgentServiceRequest(request, usageEventSchema);
  if (usageEvent instanceof Response) return usageEvent;
  await recordAiUsage(usageEvent);
  revalidateTag(aiAllowanceTag(usageEvent.ownershipPeriodId), { expire: 0 });
  return new Response(null, { status: 204 });
}
