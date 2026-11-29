import { requireMcpAuth } from "@better-auth/mcp";
import { mcpEndpoint, prototypeEnabled, serviceOrigin } from "@/lib/environment";
import { householdAuth, mcpPrintScope } from "@/lib/household/auth";
import { authorizeMcpClient } from "@/lib/print/grants";
import { printMcpHandler } from "@/lib/print/mcp";

/**
 * A verified token names a person and a client, but only a working grant names a printer.
 * This sends the client back through sign-in, where the person picks one.
 */
function connectionWithoutPrinter(): Response {
  const description = "This connection has no printer. Connect again and choose one.";
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message: description }, id: null },
    {
      status: 401,
      headers: {
        "WWW-Authenticate":
          `Bearer error="invalid_token", error_description="${description}", ` +
          `resource_metadata="${serviceOrigin()}/.well-known/oauth-protected-resource/mcp"`,
      },
    },
  );
}

let handleAuthorizedRequest: ((request: Request) => Promise<Response>) | undefined;

/** The MCP endpoint. An agent signs a person in over OAuth, then previews and prints on the printer that person chose. */
export async function POST(request: Request) {
  if (prototypeEnabled()) return new Response(null, { status: 404 });
  handleAuthorizedRequest ??= requireMcpAuth(
    householdAuth(),
    async (authorizedRequest, accessTokenClaims) => {
      const { sub: userId, azp: oauthClientId, scope } = accessTokenClaims;
      if (typeof userId !== "string" || typeof oauthClientId !== "string" || typeof scope !== "string")
        return connectionWithoutPrinter();
      const printerGrantAuthority = await authorizeMcpClient({ userId, oauthClientId });
      if (!printerGrantAuthority) return connectionWithoutPrinter();
      return printMcpHandler.fetch(authorizedRequest, {
        authInfo: {
          token: authorizedRequest.headers.get("authorization")!.replace(/^\S+\s+/, ""),
          clientId: oauthClientId,
          scopes: scope.split(" "),
          extra: { printerGrantAuthority },
        },
      });
    },
    { resource: mcpEndpoint(), requiredScopes: [mcpPrintScope] },
  );
  return handleAuthorizedRequest(request);
}
