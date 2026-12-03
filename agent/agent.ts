import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";
import { actingMember, callPrintService, printServiceError } from "./lib/receipty";

// The operator chooses the model with RECEIPTY_AGENT_MODEL, an AI Gateway model ID.
const defaultModel = "anthropic/claude-sonnet-5.5";

export default defineAgent({
  // Eve talks, remembers, prints and looks things up. It gets no shell or file tools; web search and page
  // fetching come from agent/tools.
  defaultTools: false,
  tool: false,
  // Runs before each model call. The print service says, once per turn, whether this printer
  // still has AI allowance for the month. A turn that starts inside the allowance may finish.
  model: defineDynamic(async (ctx) => {
    const { ownershipPeriodId } = actingMember(ctx.session);
    const allowance = await ctx.memo(["allowance", ctx.turn?.id ?? null], async () => {
      const response = await callPrintService("allowance", { ownershipPeriodId });
      if (!response.ok) throw await printServiceError(response);
      return (await response.json()) as { exhausted: boolean };
    });
    if (allowance.exhausted) throw new Error("This printer has used its AI allowance for the month.");
    return process.env.RECEIPTY_AGENT_MODEL ?? defaultModel;
  }),
});
