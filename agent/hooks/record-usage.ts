import { call } from "eve/events";
import { defineHook } from "eve/hooks";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

// AI Gateway bills Parallel at $5 per 1,000 searches
// (https://vercel.com/docs/ai-gateway/models-and-providers/web-search). The cost Eve reports with each
// answer covers model tokens only, so each search is charged here.
const webSearchCostUsd = 0.005;

/** Reports what the agent spent, so the print service can hold the printer to its monthly allowance. */
export default defineHook({
  events: {
    async "usage.recorded"(event, ctx) {
      const costUsd = event.data.usage.costUsd;
      if (costUsd === undefined)
        throw new Error("The model provider reported no cost for an answer, so this printer's spend cannot be tracked");
      await reportSpend(ctx, costUsd);
    },
    async "call.settled"(event, ctx) {
      const settled = call(ctx.view, event.data.callId);
      if (settled?.name === "web_search" && settled.state === "completed") await reportSpend(ctx, webSearchCostUsd);
    },
  },
});

async function reportSpend(
  ctx: { occurrence: { idempotencyKey: string }; session: Parameters<typeof actingMember>[0] },
  costUsd: number,
) {
  const response = await callPrintService("usage-events", {
    eventIdempotencyKey: ctx.occurrence.idempotencyKey,
    ownershipPeriodId: actingMember(ctx.session).ownershipPeriodId,
    costUsd,
  });
  if (!response.ok) throw await printServiceError(response);
}
