/** The service's canonical origin. Passkeys, device signatures and printed links all bind to it. */
export function serviceOrigin(): string {
  // Each preview branch is its own origin, so passkeys made on one preview stay on that preview.
  if (process.env.VERCEL_ENV === "preview") {
    const branchHost = process.env.VERCEL_BRANCH_URL;
    if (!branchHost)
      throw new Error("A preview needs VERCEL_BRANCH_URL: deploy it from a Git branch with system environment variables on");
    return "https://" + branchHost;
  }
  const configuredOrigin = process.env.PRINTSWARM_SERVICE_ORIGIN;
  if (!configuredOrigin)
    throw new Error("Set PRINTSWARM_SERVICE_ORIGIN to this service's origin, for example https://print.example.com");
  const url = new URL(configuredOrigin);
  if (url.origin !== configuredOrigin || (url.protocol !== "https:" && url.hostname !== "localhost"))
    throw new Error("PRINTSWARM_SERVICE_ORIGIN must be an HTTPS origin with no path, or http://localhost with a port");
  return configuredOrigin;
}

/** The address an agent connects to. MCP access tokens are issued for exactly this address. */
export function mcpEndpoint(): string {
  return serviceOrigin() + "/mcp";
}

/**
 * The secret this deployment sends, as x-vercel-protection-bypass, to call its own address.
 * Only a preview needs it, because a preview sits behind Vercel's login.
 */
export function ownProtectionBypass(): string | undefined {
  if (process.env.VERCEL_ENV !== "preview") return undefined;
  const protectionBypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (!protectionBypass)
    throw new Error("Create a Protection Bypass for Automation secret in the Vercel project so this preview can call itself");
  return protectionBypass;
}

/**
 * Service mode is the print service alone. Full mode adds the built-in agent and the social app.
 * An installation is in service mode unless PRINTSWARM_MODE is "full".
 */
export function fullModeEnabled(): boolean {
  return process.env.PRINTSWARM_MODE === "full";
}

/** Fixture screens for design review. They never run in production. */
export function prototypeEnabled(): boolean {
  const enabled = process.env.PRINTSWARM_PROTOTYPE === "1";
  if (enabled && process.env.VERCEL_ENV === "production")
    throw new Error("PRINTSWARM_PROTOTYPE must be disabled in production");
  return enabled;
}

/** Software printers for development and previews. They can enroll devices without an operator, so they never run in production. */
export function virtualPrintersEnabled(): boolean {
  const enabled = process.env.PRINTSWARM_VIRTUAL_PRINTERS === "1";
  if (enabled && process.env.VERCEL_ENV === "production")
    throw new Error("PRINTSWARM_VIRTUAL_PRINTERS must be disabled in production");
  return enabled;
}
