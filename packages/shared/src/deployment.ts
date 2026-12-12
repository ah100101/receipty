import { getVercelOidcToken, verifyVercelOidcToken } from "@vercel/oidc";

/**
 * The service's canonical origin. Passkeys, device signatures and printed links all bind to it.
 * On Vercel production it honours an optional RECEIPTY_SERVICE_ORIGIN override (for example when
 * an apex domain redirects to a canonical subdomain) and otherwise uses VERCEL_PROJECT_PRODUCTION_URL.
 * Previews always bind to VERCEL_BRANCH_URL. Outside Vercel, RECEIPTY_SERVICE_ORIGIN supplies it.
 */
export function serviceOrigin(): string {
  switch (process.env.VERCEL_ENV) {
    case "production": {
      const configuredOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
      if (configuredOrigin !== undefined && configuredOrigin !== "") {
        return parseConfiguredOrigin(configuredOrigin, { allowLocalhost: false });
      }
      return "https://" + vercelHost("VERCEL_PROJECT_PRODUCTION_URL");
    }
    case "preview":
      // Each preview branch is its own origin, so passkeys made on one preview stay on that preview.
      return "https://" + vercelHost("VERCEL_BRANCH_URL");
    case "development":
      return "http://" + vercelHost("VERCEL_URL");
  }
  const configuredOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  if (!configuredOrigin)
    throw new Error("Outside Vercel, set RECEIPTY_SERVICE_ORIGIN to this service's origin, for example http://localhost:3000");
  return parseConfiguredOrigin(configuredOrigin, { allowLocalhost: true });
}

function parseConfiguredOrigin(configuredOrigin: string, options: { allowLocalhost: boolean }): string {
  let url: URL;
  try {
    url = new URL(configuredOrigin);
  } catch {
    throw new Error("RECEIPTY_SERVICE_ORIGIN must be a valid origin URL");
  }
  const allowedProtocol =
    url.protocol === "https:" || (options.allowLocalhost && url.protocol === "http:" && url.hostname === "localhost");
  if (url.origin !== configuredOrigin || url.username || url.password || !allowedProtocol) {
    throw new Error(
      options.allowLocalhost
        ? "RECEIPTY_SERVICE_ORIGIN must be an HTTPS origin with no path, or http://localhost with a port"
        : "RECEIPTY_SERVICE_ORIGIN in production must be an HTTPS origin with no path, credentials, or trailing slash",
    );
  }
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

const invalidOidcTokenCodes = new Set(["ERR_VERCEL_OIDC_TOKEN_VALIDATION", "ERR_JWKS_NO_MATCHING_KEY"]);

function isInvalidOidcTokenError(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("code" in error) || typeof error.code !== "string") return false;
  const { code } = error;
  return (
    invalidOidcTokenCodes.has(code) ||
    code.startsWith("ERR_JWT_") ||
    code.startsWith("ERR_JWS_") ||
    code.startsWith("ERR_JOSE_")
  );
}

export type OperatorOidcStatus = "verified" | "invalid" | "unconfigured";

export type VerifyOidcTokenFn = typeof verifyVercelOidcToken;

/**
 * Verifies a Vercel CLI development OIDC token exchanged for a specific endpoint audience
 * against this deployment's VERCEL_PROJECT_ID. Rethrows JWKS/network failures so outages fail fast.
 */
export async function verifyOperatorOidcToken(
  token: string | null | undefined,
  audience: string,
  options?: { projectId?: string; verify?: VerifyOidcTokenFn },
): Promise<OperatorOidcStatus> {
  const projectId = options?.projectId ?? process.env.VERCEL_PROJECT_ID;
  if (!projectId) return "unconfigured";
  if (!token) return "invalid";
  const verify = options?.verify ?? verifyVercelOidcToken;
  try {
    await verify(token, { projectId, environment: "development", audience });
    return "verified";
  } catch (error) {
    if (isInvalidOidcTokenError(error)) return "invalid";
    throw error;
  }
}

const knownBlobScopes = new Set(["production", "preview", "development"]);

/**
 * Environment prefix for private Vercel Blob paths shared across the web app and Eve service.
 * Uses VERCEL_ENV on Vercel; outside Vercel, maps NODE_ENV==="production" to "production" and
 * everything else to "development". Fails fast on unrecognized VERCEL_ENV values.
 */
export function blobScope(env: NodeJS.ProcessEnv = process.env): string {
  const vercelEnv = env.VERCEL_ENV;
  if (vercelEnv !== undefined && vercelEnv !== "") {
    if (!knownBlobScopes.has(vercelEnv)) {
      throw new Error(`VERCEL_ENV must be production, preview, or development (got "${vercelEnv}")`);
    }
    return vercelEnv;
  }
  return env.NODE_ENV === "production" ? "production" : "development";
}
