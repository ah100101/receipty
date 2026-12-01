import { defineMemory } from "eve/memory";
import { fileMemory, inMemory } from "eve/memory/file";
import { byPrincipal } from "eve/memory/scope";

// A deployment keeps memory in the private Vercel Blob store that `eve integration setup file-memory`
// connected with the EVE_MEMORY_BLOB prefix. Without it, eve would fall back to the app's photo store,
// so a deployment refuses to start. Local development keeps memory in the agent process.
const deployedOnVercel = process.env.VERCEL_ENV === "production" || process.env.VERCEL_ENV === "preview";
if (deployedOnVercel && !process.env.EVE_MEMORY_BLOB_STORE_ID)
  throw new Error("Eve's memory store is not connected. Run `pnpm exec eve integration setup file-memory`.");

/** One small private document per person, which the model edits and reads back in later chats. */
export default defineMemory({
  description: "Remember lasting facts and preferences about the person you are talking with.",
  provider: fileMemory(deployedOnVercel ? {} : { backend: inMemory() }),
  scope: byPrincipal,
});
