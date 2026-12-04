import { defineMemory } from "eve/memory";
import { receiptyMemoryProvider } from "../lib/receipty";

// The second memory: one small document shared by everyone at a printer, such as "bins go out
// Tuesday night". It belongs to the printer's current ownership, so a printer handed to a new
// household starts empty.
export default defineMemory({
  description:
    "Remember lasting facts about this printer's household that everyone at the printer may see, such as bin days, house rules or a pet's name. Personal facts belong in the person's own memory.",
  provider: receiptyMemoryProvider(),
  scope(ctx) {
    const caller = ctx.session.auth.current ?? ctx.session.auth.initiator;
    const ownershipPeriodId = caller?.attributes.ownershipPeriodId;
    if (caller?.authenticator !== "receipty" || typeof ownershipPeriodId !== "string") return null;
    return ownershipPeriodId;
  },
});
