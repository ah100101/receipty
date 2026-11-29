/** The service's one canonical origin. Passkeys, device signatures and printed links all bind to it. */
export function serviceOrigin(): string {
  const configuredOrigin = process.env.PRINTSWARM_SERVICE_ORIGIN;
  if (!configuredOrigin)
    throw new Error("Set PRINTSWARM_SERVICE_ORIGIN to this service's origin, for example https://print.example.com");
  const url = new URL(configuredOrigin);
  if (url.origin !== configuredOrigin || (url.protocol !== "https:" && url.hostname !== "localhost"))
    throw new Error("PRINTSWARM_SERVICE_ORIGIN must be an HTTPS origin with no path, or http://localhost with a port");
  return configuredOrigin;
}

/** Fixture screens for design review. They never run in production. */
export function prototypeEnabled(): boolean {
  const enabled = process.env.PRINTSWARM_PROTOTYPE === "1";
  if (enabled && process.env.VERCEL_ENV === "production")
    throw new Error("PRINTSWARM_PROTOTYPE must be disabled in production");
  return enabled;
}

/** Software printers for local development. They can enroll devices without an operator, so they never run on Vercel. */
export function virtualPrintersEnabled(): boolean {
  const enabled = process.env.PRINTSWARM_VIRTUAL_PRINTERS === "1";
  if (enabled && process.env.VERCEL)
    throw new Error("PRINTSWARM_VIRTUAL_PRINTERS is a local development setting and must not be set on Vercel");
  return enabled;
}
