import { getVercelOidcToken } from "@vercel/oidc";

/**
 * The service's canonical origin. Passkeys, device signatures and printed links all bind to it.
 * On Vercel it comes from Vercel's own variables: the production domain, each preview's branch
 * address, and the address `vercel dev` listens on. Outside Vercel, such as `next start` in the
 * check scripts, RECEIPTY_SERVICE_ORIGIN supplies it.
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
  const configuredOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  if (!configuredOrigin)
    throw new Error("Outside Vercel, set RECEIPTY_SERVICE_ORIGIN to this service's origin, for example http://localhost:3000");
  const url = new URL(configuredOrigin);
  if (url.origin !== configuredOrigin || (url.protocol !== "https:" && url.hostname !== "localhost"))
    throw new Error("RECEIPTY_SERVICE_ORIGIN must be an HTTPS origin with no path, or http://localhost with a port");
  return configuredOrigin;
}

function vercelHost(name: string): string {
  const host = process.env[name];
  if (!host)
    throw new Error(name + " is missing. Turn on system environment variables in the Vercel project, and deploy previews from a Git branch.");
  return host;
}

/**
 * Headers that let this deployment call its own public address through Vercel's login. A project
 * may always call its own deployments in the same environment with its OIDC token (Trusted
 * Sources), so no shared secret is needed. Local development has no login to pass.
 */
export async function ownDeploymentHeaders(): Promise<Record<string, string>> {
  if (process.env.VERCEL_ENV !== "preview" && process.env.VERCEL_ENV !== "production") return {};
  const token = await getVercelOidcToken();
  if (!token)
    throw new Error("This deployment has no Vercel OIDC token. Turn on Secure Backend Access with OIDC Federation in the Vercel project.");
  return { "x-vercel-trusted-oidc-idp-token": token };
}
