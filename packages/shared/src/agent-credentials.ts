import { createHmac } from "node:crypto";

// Eve runs as its own service. Two credentials connect it to the web app, and both derive from
// BETTER_AUTH_SECRET so an installation has nothing extra to configure:
// - short-lived browser access tokens signed by the web app and verified by the agent, and
// - a service bearer secret the agent presents when calling internal routes under /api/agent.

function derivedSecret(purpose: string): string {
  const authSecret = process.env.BETTER_AUTH_SECRET;
  if (!authSecret || authSecret.length < 32)
    throw new Error("Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.");
  return createHmac("sha256", authSecret).update(purpose).digest("base64url");
}

export const agentAccessTokenAudience = "receipty-agent";

/** Signing and verification secret for short-lived member access tokens sent to Eve. */
export const agentAccessTokenSecret = () => derivedSecret("receipty agent access tokens");

/** Bearer secret the Eve service presents to the web app's internal /api/agent/* routes. */
export const agentServiceSecret = () => derivedSecret("receipty agent service");
