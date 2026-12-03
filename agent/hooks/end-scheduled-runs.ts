import { defineHook } from "eve/hooks";

/** A scheduled slip's session does one turn and has no one to talk to after it, so it ends there. */
export default defineHook({
  events: {
    "turn.settled"(_event, ctx) {
      if (ctx.session.schedule) ctx.end("The scheduled slip's turn is over.");
    },
  },
});
