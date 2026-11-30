import { defineHook } from "eve/hooks";
import { actingMember, callPrintService, printServiceError } from "../lib/printswarm";

/** Reports what each model answer cost, so the print service can hold the printer to its monthly allowance. */
export default defineHook({
  events: {
    async "usage.recorded"(event, ctx) {
      const costUsd = event.data.usage.costUsd;
      if (costUsd === undefined)
        throw new Error("The model provider reported no cost for an answer, so this printer's spend cannot be tracked");
      const response = await callPrintService("usage-events", {
        eventIdempotencyKey: ctx.occurrence.idempotencyKey,
        ownershipPeriodId: actingMember(ctx.session).ownershipPeriodId,
        costUsd,
      });
      if (!response.ok) throw await printServiceError(response);
    },
  },
});
