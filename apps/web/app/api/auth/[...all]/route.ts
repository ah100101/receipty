import { browserNavigationAuthorizeRequest, householdAuth } from "@/lib/household/auth";

// Expose only the ceremonies used by the household UI and by MCP clients signing a person in.
// Credential deletion and public signup are closed.
const paths = new Set([
  "GET/passkey/generate-register-options",
  "GET/passkey/generate-authenticate-options",
  "POST/passkey/verify-registration",
  "POST/passkey/verify-authentication",
  "POST/sign-out",
  "GET/.well-known/oauth-authorization-server",
  "GET/oauth2/authorize",
  "POST/oauth2/token",
  "POST/oauth2/revoke",
]);
async function handle(request: Request) {
  const path = new URL(request.url).pathname.slice("/api/auth".length);
  const route = request.method + path;
  if (!paths.has(route))
    return new Response(null, { status: 404 });
  const authRequest = route === "GET/oauth2/authorize" ? browserNavigationAuthorizeRequest(request) : request;
  return householdAuth().handler(authRequest);
}
export { handle as GET, handle as POST };
