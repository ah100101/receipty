import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

// The operator chooses the model with RECEIPTY_AGENT_MODEL, an AI Gateway model ID.
const defaultModel = "anthropic/claude-sonnet-5.5";

export default defineAgent({
  // Eve talks, remembers, prints and looks things up. It gets no shell or file tools; web search and page
  // fetching come from agent/tools. Monthly allowance is enforced before a turn starts in agent/channels/eve.ts
  // and agent/schedules/tasks.ts so refusals never create failed turns.
  defaultTools: false,
  tool: false,
  model: defineDynamic(() => process.env.RECEIPTY_AGENT_MODEL ?? defaultModel),
});
