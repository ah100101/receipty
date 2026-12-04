import { defineAgent } from "eve";
import { defineDynamic } from "eve/models";

// The operator chooses the model with RECEIPTY_AGENT_MODEL, an AI Gateway model ID.
const defaultModel = "anthropic/claude-sonnet-5.5";

export default defineAgent({
  // Eve gets its default tools (bash wrapped in agent/tools/bash.ts, read_file, write_file,
  // edit_file, web_fetch, and web_search overridden in agent/tools/web_search.ts) on the
  // locked-down offline sandbox in agent/sandbox.ts, plus glob/grep, print tools backed by the
  // same lib/print core as /mcp, memory, schedules, and household tools. The built-in root-copy
  // `agent` tool stays off so turns stay single-session against the monthly allowance and chat history.
  tool: false,
  model: defineDynamic(() => process.env.RECEIPTY_AGENT_MODEL ?? defaultModel),
});
