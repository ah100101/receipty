import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { APIError } from "better-auth/api";
import { and, eq } from "drizzle-orm";
import { oauthConsent } from "@/db/schema";
import { database } from "@/lib/database";
import { serviceOrigin } from "@/lib/environment";
import { householdAuth, mcpPrintScope } from "@/lib/household/auth";
import { memberPrinters } from "@/lib/household/membership";
import { connectMcpClient, maximumGrantLabelCharacters } from "./grants";

// Connecting an MCP client. Its sign-in request arrives at the consent page as a signed query.
// The person approves it for one printer, and that choice is saved as a printer grant.

/** What the consent page shows about a request. The name is the client's own claim. The addresses are verified. */
export type McpConnectionRequest = {
  oauthClientId: string;
  clientName: string;
  /** Where the sign-in result goes: a host, an app link, or null for an app on the person's own device. */
  redirectDestination: string | null;
  /** The host of the client's metadata document, when its ID is one. */
  clientIdHost: string | null;
};

const loopbackHostnames = new Set(["localhost", "127.0.0.1", "[::1]"]);
const internalAuthFailurePaths = ["/connect/error", "/api/auth/error", "/connect/sign-in"];

function isInternalAuthFailureUrl(parsed: URL, appOrigin: string): boolean {
  const canonical = new URL(appOrigin);
  return (
    parsed.origin === canonical.origin &&
    internalAuthFailurePaths.some((prefix) => parsed.pathname === prefix || parsed.pathname.startsWith(prefix + "/"))
  );
}

/** True only when Better Auth returned a real OAuth authorization-code redirect back to the client. */
export function isApprovedOAuthRedirect(url: string, appOrigin: string): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url, appOrigin);
  } catch {
    return false;
  }
  if (isInternalAuthFailureUrl(parsed, appOrigin)) return false;
  return Boolean(parsed.searchParams.get("code")) && !parsed.searchParams.get("error");
}

/** True only when Better Auth returned a denial redirect to the client instead of an internal error page. */
export function isDeclinedOAuthRedirect(url: string, appOrigin: string): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url, appOrigin);
  } catch {
    return false;
  }
  if (isInternalAuthFailureUrl(parsed, appOrigin)) return false;
  return Boolean(parsed.searchParams.get("error"));
}

/**
 * Rebuilds the signed query from a page's search parameters. Better Auth lists the names it signed
 * in `ba_param`, so anything else in the address is left out and cannot break the signature.
 */
export function signedOAuthQueryFrom(searchParams: Record<string, string | string[] | undefined>): string {
  const signedNames = new Set(["sig", "ba_param", ...[searchParams.ba_param ?? []].flat()]);
  const signedQuery = new URLSearchParams();
  for (const [name, value] of Object.entries(searchParams))
    if (signedNames.has(name)) for (const item of [value ?? []].flat()) signedQuery.append(name, item);
  return signedQuery.toString();
}

export function requestedOAuthScopesFrom(signedOAuthQuery: string): string[] {
  const scope = new URLSearchParams(signedOAuthQuery).get("scope") ?? "";
  return scope.split(/\s+/).filter(Boolean);
}

/** Verifies the signed OAuth query and checks that it requests the `print` scope before showing sign-in. */
export async function hasValidSignedOAuthQuery(signedOAuthQuery: string): Promise<boolean> {
  if (!signedOAuthQuery) return false;
  const { secret } = await householdAuth().$context;
  if (!(await verifyOAuthQueryParams(signedOAuthQuery, secret))) return false;
  const query = new URLSearchParams(signedOAuthQuery);
  if (!query.get("client_id") || !query.get("redirect_uri")) return false;
  return requestedOAuthScopesFrom(signedOAuthQuery).includes(mcpPrintScope);
}

/**
 * The request behind a signed query, or null when the query was changed, has expired, lacks the print scope,
 * or names an unknown client.
 * `requestHeaders` carry the person's session, which Better Auth requires to describe a client.
 */
export async function readMcpConnectionRequest(
  signedOAuthQuery: string,
  requestHeaders: Headers,
): Promise<McpConnectionRequest | null> {
  const auth = householdAuth();
  const { secret } = await auth.$context;
  if (!(await verifyOAuthQueryParams(signedOAuthQuery, secret))) return null;
  const query = new URLSearchParams(signedOAuthQuery);
  const oauthClientId = query.get("client_id");
  const redirectUri = query.get("redirect_uri");
  if (!oauthClientId || !redirectUri) return null;
  if (!requestedOAuthScopesFrom(signedOAuthQuery).includes(mcpPrintScope)) return null;
  let clientName: string | undefined;
  try {
    const client = await auth.api.getOAuthClientPublic({ query: { client_id: oauthClientId }, headers: requestHeaders });
    clientName = client.client_name;
  } catch (error) {
    if (error instanceof APIError && error.status === "NOT_FOUND") return null;
    throw error;
  }
  const redirect = new URL(redirectUri);
  const redirectsOverHttp = redirect.protocol === "https:" || redirect.protocol === "http:";
  const clientIdUrl = URL.canParse(oauthClientId) ? new URL(oauthClientId) : null;
  return {
    oauthClientId,
    clientName: clientName?.trim().slice(0, maximumGrantLabelCharacters) || "An MCP client",
    redirectDestination: !redirectsOverHttp ? redirectUri : loopbackHostnames.has(redirect.hostname) ? null : redirect.host,
    clientIdHost: clientIdUrl?.protocol === "https:" ? clientIdUrl.host : null,
  };
}

/**
 * Approves the request for one of the person's printers. Returns where to send the browser next,
 * or null when the request is no longer valid or the person is not a member of that printer.
 */
export async function approveMcpConnection(
  actor: { userId: string },
  signedOAuthQuery: string,
  ownershipPeriodId: string,
  requestHeaders: Headers,
): Promise<string | null> {
  const request = await readMcpConnectionRequest(signedOAuthQuery, requestHeaders);
  if (!request) return null;
  // Checked before Better Auth issues anything. connectMcpClient checks it again when it saves the grant.
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return null;
  let approval: { url: string };
  try {
    approval = await householdAuth().api.oauth2Consent({
      body: { accept: true, oauth_query: signedOAuthQuery },
      headers: requestHeaders,
    });
    if (!isApprovedOAuthRedirect(approval.url, serviceOrigin())) return null;
    if (!(await connectMcpClient(actor, ownershipPeriodId, request.oauthClientId, request.clientName))) return null;
    return approval.url;
  } finally {
    // Better Auth remembers an approval and skips this page next time. Receipty always forgets it,
    // even if a step after oauth2Consent fails, because every connection has to say which printer.
    await database()
      .delete(oauthConsent)
      .where(and(eq(oauthConsent.userId, actor.userId), eq(oauthConsent.clientId, request.oauthClientId)));
  }
}

/**
 * Declines the request. Returns where to send the browser, which tells the client it was refused,
 * or null when the request is no longer valid.
 */
export async function declineMcpConnection(signedOAuthQuery: string, requestHeaders: Headers): Promise<string | null> {
  if (!(await readMcpConnectionRequest(signedOAuthQuery, requestHeaders))) return null;
  const refusal = await householdAuth().api.oauth2Consent({
    body: { accept: false, oauth_query: signedOAuthQuery },
    headers: requestHeaders,
  });
  if (!isDeclinedOAuthRedirect(refusal.url, serviceOrigin())) return null;
  return refusal.url;
}
