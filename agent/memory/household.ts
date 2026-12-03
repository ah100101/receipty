import { defineMemory } from "eve/memory";
import { fileMemory, inMemory } from "eve/memory/file";

// The second memory: one small document shared by everyone at a printer, such as "bins go out
// Tuesday night". It belongs to the printer's current ownership, so a printer handed to a new
// household starts empty. file.ts explains where memory is stored.
const deployedOnVercel = process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview";

export default defineMemory({
  description:
    "Remember lasting facts about this printer's household that everyone at the printer may see, such as bin days, house rules or a pet's name. Personal facts belong in the person's own memory.",
  provider: fileMemory(deployedOnVercel ? {} : { backend: inMemory() }),
  scope(ctx) {
    const caller = ctx.session.auth.current;
    const ownershipPeriodId = caller?.attributes.ownershipPeriodId;
    if (caller?.authenticator !== "receipty" || typeof ownershipPeriodId !== "string") return null;
    return ownershipPeriodId;
  },
});
