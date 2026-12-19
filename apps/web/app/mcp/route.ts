import { requireMcpAuth } from "@better-auth/mcp";
import { mcpEndpoint, serviceOrigin } from "@/lib/environment";
import { householdAuth, mcpPrintScope } from "@/lib/household/auth";
import { authorizeMcpClient } from "@/lib/print/grants";
import { noStore } from "@/lib/http";
import type { PrintCaller } from "@/lib/print/jobs";
import { jsonRpcError, printMcpHandler, readSingleJsonRpcBody } from "@/lib/print/mcp";

/** Rejects DNS-rebinding Host headers and cross-origin browser requests before reading the body. */
function validateRequestOrigin(request: Request): Response | null {
  const canonical = new URL(serviceOrigin());
  const host = request.headers.get("host");
  if (host && host.toLowerCase() !== canonical.host.toLowerCase())
    return jsonRpcError(421, -32000, "Invalid Host header.");
  const origin = request.headers.get("origin");
  if (origin && origin !== canonical.origin) return jsonRpcError(403, -32000, "Cross-origin MCP requests are not allowed.");
  return null;
}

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
        ...noStore,
        "WWW-Authenticate":
          `Bearer error="invalid_token", error_description="${description}", ` +
          `resource_metadata="${serviceOrigin()}/.well-known/oauth-protected-resource/mcp"`,
      },
    },
  );
}

let handleAuthorizedRequest: ((request: Request) => Promise<Response>) | undefined;

/** The MCP endpoint. An agent signs a person in over OAuth, then previews, prints and inspects jobs on the printer that person chose. */
export async function POST(request: Request) {
  const originError = validateRequestOrigin(request);
  if (originError) return originError;
  handleAuthorizedRequest ??= requireMcpAuth(
    householdAuth(),
    async (authorizedRequest, accessTokenClaims) => {
      const { sub: userId, azp: oauthClientId, scope, iat: issuedAt } = accessTokenClaims;
      if (
        typeof userId !== "string" ||
        typeof oauthClientId !== "string" ||
        typeof scope !== "string" ||
        typeof issuedAt !== "number"
      )
        return connectionWithoutPrinter();
      const printerGrantAuthority = await authorizeMcpClient({ userId, oauthClientId, issuedAt });
      if (!printerGrantAuthority) return connectionWithoutPrinter();
      const parsed = await readSingleJsonRpcBody(authorizedRequest);
      if (parsed instanceof Response) return parsed;
      return printMcpHandler.fetch(authorizedRequest, {
        parsedBody: parsed.parsedBody,
        authInfo: {
          token: authorizedRequest.headers.get("authorization")!.replace(/^\S+\s+/, ""),
          clientId: oauthClientId,
          scopes: scope.split(" "),
          extra: { printCaller: printerGrantAuthority satisfies PrintCaller },
        },
      });
    },
    { resource: mcpEndpoint(), requiredScopes: [mcpPrintScope] },
  );
  return handleAuthorizedRequest(request);
}
