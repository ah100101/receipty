import { getVercelOidcToken } from "@vercel/oidc";
import { createHmac } from "node:crypto";
import { extractBearerToken, verifyJwtHmac } from "eve/channels/auth";

// How the agent reaches the Receipty app, which signs people in and owns the print service.
// apps/web/lib/agent/credentials.ts derives the same two secrets. Change the labels there too.

function derivedSecret(purpose: string): string {
  const authSecret = process.env.BETTER_AUTH_SECRET;
  if (!authSecret || authSecret.length < 32)
    throw new Error("Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.");
  return createHmac("sha256", authSecret).update(purpose).digest("base64url");
}

/** Verifies the access tokens the app signs for signed-in members. */
export const accessTokenSecret = () => derivedSecret("receipty agent access tokens");
export const accessTokenAudience = "receipty-agent";

/** The app's origin, worked out the same way as the app's own serviceOrigin(). It issues this agent's access tokens and serves the print service. */
export function serviceOrigin(): string {
  switch (process.env.VERCEL_ENV) {
    case "production":
      return "https://" + vercelHost("VERCEL_PROJECT_PRODUCTION_URL");
    case "preview":
      return "https://" + vercelHost("VERCEL_BRANCH_URL");
    case "development":
      return "http://" + vercelHost("VERCEL_URL");
  }
  const configuredOrigin = process.env.RECEIPTY_SERVICE_ORIGIN;
  if (!configuredOrigin)
    throw new Error("Outside Vercel, set RECEIPTY_SERVICE_ORIGIN to the app's origin, for example http://localhost:3000");
  return configuredOrigin;
}

function vercelHost(name: string): string {
  const host = process.env[name];
  if (!host)
    throw new Error(name + " is missing. Turn on system environment variables in the Vercel project, and deploy previews from a Git branch.");
  return host;
}

/** What the app signs into a member's access token. apps/web/lib/agent/credentials.ts writes them. */
export type AccessTokenClaims = {
  sub: string;
  printer: string;
  printer_name: string;
  printer_voice: string;
  person_name: string;
  /** The IANA time zone of the person's browser. Only tokens sent to a browser carry it. */
  time_zone?: string;
  eve_session?: string;
  may_start_session?: boolean;
};

/** The claims of a valid access token the app signed, or null when the request carries none. */
export async function verifiedAccessToken(request: Request): Promise<AccessTokenClaims | null> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return null;
  const verified = await verifyJwtHmac(token, {
    algorithm: "HS256",
    issuer: serviceOrigin(),
    audiences: [accessTokenAudience],
    secret: accessTokenSecret(),
  });
  if (!verified.ok) return null;
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as AccessTokenClaims;
}

/** Who a session acts for, as eve records it. Tools and hooks read it back with actingMember(). */
export function memberAuth(claims: AccessTokenClaims) {
  return {
    authenticator: "receipty",
    principalId: claims.sub,
    principalType: "user",
    attributes: {
      ownershipPeriodId: claims.printer,
      printerName: claims.printer_name,
      printerVoice: claims.printer_voice,
      personName: claims.person_name,
      ...(claims.time_zone ? { timeZone: claims.time_zone } : {}),
    },
  };
}

/** The person a session belongs to and the printer they are talking with. */
export type ActingMember = { userId: string; ownershipPeriodId: string };

type SessionCaller = {
  readonly authenticator: string;
  readonly principalId: string;
  readonly attributes: Readonly<Record<string, string | readonly string[]>>;
};

/** Reads who a session acts for from what the channel recorded when the app started it. */
export function actingMember(session: { readonly auth: { readonly initiator?: SessionCaller | null } }): ActingMember {
  const initiator = session.auth.initiator;
  const ownershipPeriodId = initiator?.attributes.ownershipPeriodId;
  if (initiator?.authenticator !== "receipty" || typeof ownershipPeriodId !== "string")
    throw new Error("This session was not started by the Receipty app, so it has no person or printer");
  return { userId: initiator.principalId, ownershipPeriodId };
}

/** Calls one of the app's internal routes under /api/agent. */
export async function callPrintService(route: string, body: unknown, abortSignal?: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = {
    authorization: "Bearer " + derivedSecret("receipty agent service"),
    "content-type": "application/json",
  };
  // Eve cannot reach the app over a Vercel Services binding, so it calls the app's public address.
  // A project may always call its own deployments in the same environment with its OIDC token
  // (Trusted Sources), which passes Vercel's login without a shared secret.
  if (process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "production") {
    const token = await getVercelOidcToken();
    if (!token) throw new Error("This deployment has no Vercel OIDC token, so the agent cannot reach the app");
    headers["x-vercel-trusted-oidc-idp-token"] = token;
  }
  return fetch(serviceOrigin() + "/api/agent/" + route, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal: abortSignal,
  });
}

/** Turns a refusal from the print service into an error the model can read and act on. */
export async function printServiceError(response: Response): Promise<Error> {
  const problem = (await response.json().catch(() => null)) as {
    detail?: string;
    errors?: { pointer: string; detail: string }[];
  } | null;
  const fieldErrors = problem?.errors?.map((error) => `${error.pointer || "/"}: ${error.detail}`).join("; ");
  return new Error(
    [problem?.detail ?? `The print service answered HTTP ${response.status}.`, fieldErrors].filter(Boolean).join(" "),
  );
}
