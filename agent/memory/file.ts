import { defineMemory } from "eve/memory";
import { fileMemory, inMemory } from "eve/memory/file";
import { byPrincipal } from "eve/memory/scope";

// A deployment keeps memory in the private Vercel Blob store connected to the project.
// Local development keeps it in the agent process, where it lasts until the process stops.
const deployedOnVercel = process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview";

/** One small private document per person, which the model edits and reads back in later chats. */
export default defineMemory({
  description: "Remember lasting facts and preferences about the person you are talking with.",
  provider: fileMemory(deployedOnVercel ? {} : { backend: inMemory() }),
  scope: byPrincipal,
});
