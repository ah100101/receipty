import { defineMemory } from "eve/memory";
import { byPrincipal } from "eve/memory/scope";
import { receiptyMemoryProvider } from "../lib/receipty";

/** One small private document per person, which the model edits and reads back in later chats. */
export default defineMemory({
  description: "Remember lasting facts and preferences about the person you are talking with.",
  provider: receiptyMemoryProvider(),
  scope: byPrincipal,
});
