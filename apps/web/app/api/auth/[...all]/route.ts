import { householdAuth } from "@/lib/household/auth";
import { prototypeEnabled } from "@/lib/printer-environment";

// Expose only the ceremonies used by the household UI. Credential deletion and public signup are closed.
const paths = new Set([
  "GET/passkey/generate-register-options",
  "GET/passkey/generate-authenticate-options",
  "POST/passkey/verify-registration",
  "POST/passkey/verify-authentication",
  "POST/sign-out",
]);
async function handle(request: Request) {
  const path = new URL(request.url).pathname.slice("/api/auth".length);
  if (prototypeEnabled() || !paths.has(request.method + path))
    return new Response(null, { status: 404 });
  return householdAuth().handler(request);
}
export { handle as GET, handle as POST };
