import { call } from "eve/events";
import { defineHook } from "eve/hooks";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

// AI Gateway bills Parallel at $5 per 1,000 searches
// (https://vercel.com/docs/ai-gateway/models-and-providers/web-search). The cost Eve reports with each
// answer covers model tokens only, so search and sandbox compute are charged here too.
const webSearchCostUsd = 0.005;
const bashRunCostUsd = 0.002;

/**
 * Reports what the agent spent, so the print service can hold the printer to its monthly allowance.
 * Usage reporting retries once and logs rather than throwing, so a transient billing hiccup never
 * crashes the user's running turn.
 */
export default defineHook({
  events: {
    async "usage.recorded"(event, ctx) {
      const costUsd = event.data.usage.costUsd;
      if (costUsd === undefined) {
        console.warn("Model provider reported no costUsd for usage event", {
          sessionId: ctx.session.id,
          idempotencyKey: ctx.occurrence.idempotencyKey,
        });
        return;
      }
      await reportSpend(ctx, costUsd);
    },
    async "call.settled"(event, ctx) {
      const settled = call(ctx.view, event.data.callId);
      if (settled?.name === "web_search" && settled.state === "completed") await reportSpend(ctx, webSearchCostUsd);
      if (settled?.name === "bash" && (settled.state === "completed" || settled.state === "failed"))
        await reportSpend(ctx, bashRunCostUsd);
    },
  },
});

async function reportSpend(
  ctx: {
    occurrence: { idempotencyKey: string; abortSignal?: AbortSignal };
    session: Parameters<typeof actingMember>[0];
  },
  costUsd: number,
) {
  const payload = {
    eventIdempotencyKey: ctx.occurrence.idempotencyKey,
    ownershipPeriodId: actingMember(ctx.session).ownershipPeriodId,
    costUsd,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await callPrintService("usage-events", payload, ctx.occurrence.abortSignal);
      if (response.ok) return;
      const error = await printServiceError(response);
      if (response.status < 500 || attempt === 1) {
        console.error("Failed to record agent usage", { status: response.status, message: error.message });
        return;
      }
    } catch (error) {
      if (attempt === 1) {
        console.error("Failed to record agent usage", error);
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
