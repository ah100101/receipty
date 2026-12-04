import { requireMcpAuth } from "@better-auth/mcp";
import { mcpEndpoint, serviceOrigin } from "@/lib/environment";
import { householdAuth, mcpPrintScope } from "@/lib/household/auth";
import { authorizeMcpClient } from "@/lib/print/grants";
import { noStore } from "@/lib/print/http";
import type { PrintCaller } from "@/lib/print/jobs";
import { printMcpHandler } from "@/lib/print/mcp";

// Match the REST print API's 64 KiB body limit and reject JSON-RPC batch arrays so a single
// HTTP request cannot amplify Satori + Sharp rendering 100x.
const maximumMcpRequestBytes = 64 * 1024;

function jsonRpcError(status: number, code: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status, headers: noStore });
}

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

/** Reads at most `maximumMcpRequestBytes` and rejects JSON-RPC batch arrays, returning a replayable Request. */
async function readBoundedSingleRpcRequest(request: Request): Promise<Request | Response> {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maximumMcpRequestBytes)
    return jsonRpcError(413, -32000, `MCP requests are limited to ${maximumMcpRequestBytes} bytes.`);
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumMcpRequestBytes) {
        await reader.cancel().catch(() => undefined);
        return jsonRpcError(413, -32000, `MCP requests are limited to ${maximumMcpRequestBytes} bytes.`);
      }
      chunks.push(value);
    }
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(bytes.toString("utf8"));
    } catch {
      return jsonRpcError(400, -32700, "Parse error: request body is not valid JSON.");
    }
    if (Array.isArray(parsed)) return jsonRpcError(400, -32600, "JSON-RPC batch requests are not supported.");
  }
  return new Request(request.url, { method: request.method, headers: request.headers, body: bytes });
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
      const { sub: userId, azp: oauthClientId, scope } = accessTokenClaims;
      if (typeof userId !== "string" || typeof oauthClientId !== "string" || typeof scope !== "string")
        return connectionWithoutPrinter();
      const printerGrantAuthority = await authorizeMcpClient({ userId, oauthClientId });
      if (!printerGrantAuthority) return connectionWithoutPrinter();
      const bounded = await readBoundedSingleRpcRequest(authorizedRequest);
      if (bounded instanceof Response) return bounded;
      return printMcpHandler.fetch(bounded, {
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
