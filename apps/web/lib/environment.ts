/**
 * The service's canonical origin. Passkeys, device signatures and printed links all bind to it.
 * On Vercel it comes from Vercel's own variables: the production domain, each preview's branch
 * address, and the address `vercel dev` listens on. Outside Vercel, such as `next start` in the
 * check scripts, PRINTSWARM_SERVICE_ORIGIN supplies it.
 */
export function serviceOrigin(): string {
  switch (process.env.VERCEL_ENV) {
    case "production":
      return "https://" + vercelHost("VERCEL_PROJECT_PRODUCTION_URL");
    case "preview":
      // Each preview branch is its own origin, so passkeys made on one preview stay on that preview.
      return "https://" + vercelHost("VERCEL_BRANCH_URL");
    case "development":
      return "http://" + vercelHost("VERCEL_URL");
  }
  const configuredOrigin = process.env.PRINTSWARM_SERVICE_ORIGIN;
  if (!configuredOrigin)
    throw new Error("Outside Vercel, set PRINTSWARM_SERVICE_ORIGIN to this service's origin, for example http://localhost:3000");
  const url = new URL(configuredOrigin);
  if (url.origin !== configuredOrigin || (url.protocol !== "https:" && url.hostname !== "localhost"))
    throw new Error("PRINTSWARM_SERVICE_ORIGIN must be an HTTPS origin with no path, or http://localhost with a port");
  return configuredOrigin;
}

function vercelHost(name: string): string {
  const host = process.env[name];
  if (!host)
    throw new Error(name + " is missing. Turn on system environment variables in the Vercel project, and deploy previews from a Git branch.");
  return host;
}

/** The address an agent connects to. MCP access tokens are issued for exactly this address. */
export function mcpEndpoint(): string {
  return serviceOrigin() + "/mcp";
}

/**
 * The secret the virtual printer station sends, as x-vercel-protection-bypass, to reach this
 * deployment's public device routes the way a board does. Previews are always behind Vercel's
 * login, so they must have one. Production sends it when the project has one.
 */
export function ownProtectionBypass(): string | undefined {
  const protectionBypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || undefined;
  if (process.env.VERCEL_ENV === "preview" && !protectionBypass)
    throw new Error("Create a Protection Bypass for Automation secret in the Vercel project so this preview can call itself");
  return process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "production" ? protectionBypass : undefined;
}

/**
 * Full mode, the default, is the print service with the built-in agent and the social app.
 * PRINTSWARM_MODE=service runs the print service alone.
 */
export function fullModeEnabled(): boolean {
  const mode = process.env.PRINTSWARM_MODE;
  if (mode !== undefined && mode !== "service")
    throw new Error('PRINTSWARM_MODE accepts only "service". Leave it unset for full mode.');
  return mode !== "service";
}

/** Software printers for development and previews. They can enroll devices without an operator, so they never run in production. */
export function virtualPrintersEnabled(): boolean {
  const enabled = process.env.PRINTSWARM_VIRTUAL_PRINTERS === "1";
  if (enabled && process.env.VERCEL_ENV === "production")
    throw new Error("PRINTSWARM_VIRTUAL_PRINTERS must be disabled in production");
  return enabled;
}
