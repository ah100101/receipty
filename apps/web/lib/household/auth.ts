import { betterAuth } from "better-auth/minimal";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins/jwt";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { passkey } from "@better-auth/passkey";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { betterAuthTables } from "@/db/schema";
import { database } from "@/lib/database";
import { mcpEndpoint, prototypeEnabled, serviceOrigin } from "@/lib/environment";
import { activeAttempt, attemptCookie } from "./store";

/** The one permission an MCP client asks for: preview and print on the chosen printer, and read its own jobs. */
export const mcpPrintScope = "print";

function configureAuth() {
  const origin = new URL(serviceOrigin());
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.");
  return betterAuth({
    appName: "Printswarm",
    secret,
    baseURL: origin.origin,
    trustedOrigins: [origin.origin],
    database: drizzleAdapter(database(), { provider: "pg", schema: betterAuthTables, transaction: true }),
    advanced: { cookiePrefix: "printswarm" },
    // The JWT plugin exists only to sign MCP access tokens. Its own session-token route stays off.
    disabledPaths: ["/token"],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/passkey/verify-registration" || ctx.body?.createSession !== true) return;
        // Resolve eligibility before the adapter opens its transaction and reserves a DB connection.
        const pending = await activeAttempt(ctx.getCookie(attemptCookie) ?? undefined);
        if (!pending) throw new APIError("FORBIDDEN", { message: "Reopen a valid claim slip." });
        return { context: { context: { householdSignup: pending } } };
      }),
    },
    plugins: [
      passkey({
        rpID: origin.hostname,
        rpName: "Printswarm",
        origin: origin.origin,
        authenticatorSelection: {
          residentKey: "required",
          requireResidentKey: true,
          userVerification: "required",
        },
        registration: {
          requireSession: false,
          async resolveUser({ ctx, context }) {
            const pending = await activeAttempt(ctx.getCookie(attemptCookie) ?? undefined);
            if (context !== "claim" || !pending)
              throw new APIError("FORBIDDEN", { message: "Open a valid claim slip first." });
            return { id: pending.userId, name: pending.displayName, displayName: pending.displayName };
          },
          async afterVerification({ ctx, context, user }) {
            if (context !== "claim") {
              const current = await getSessionFromCtx(ctx);
              if (
                !current ||
                current.user.id !== user.id ||
                Date.now() - current.session.createdAt.getTime() > 10 * 60_000
              )
                throw new APIError("FORBIDDEN", { message: "Sign in again to add a passkey." });
              return;
            }
            const pending = (
              ctx.context as typeof ctx.context & {
                householdSignup?: Awaited<ReturnType<typeof activeAttempt>>;
              }
            ).householdSignup;
            if (!pending || pending.userId !== user.id || !ctx.body?.createSession)
              throw new APIError("FORBIDDEN", { message: "Reopen the claim slip and try again." });
            // Better Auth requires a unique email field. This reserved address has no delivery or sign-in role.
            const created = await ctx.context.internalAdapter.createUser(
              {
                name: pending.displayName,
                email: pending.userId + "@passkeys.invalid",
                emailVerified: false,
              },
              { method: "passkey" },
            );
            return { userId: created.id };
          },
        },
      }),
      jwt({ disableSettingJwtHeader: true }),
      // Lets an agent sign a person in over OAuth and receive tokens that work only at the MCP endpoint.
      // Which printer a client may use is a printer_grant, chosen on the consent page.
      mcp({
        loginPage: "/connect/sign-in",
        consentPage: "/connect/consent",
        resource: mcpEndpoint(),
        scopes: [mcpPrintScope, "offline_access"],
        grantTypes: ["authorization_code", "refresh_token"],
      }),
      // A client identifies itself by the address of a metadata document it hosts, so nothing is registered ahead of time.
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ],
  });
}
let instance: ReturnType<typeof configureAuth> | undefined;
export const householdAuth = () => (instance ??= configureAuth());

/** OAuth discovery documents live at fixed addresses outside /api/auth. Their routes hand the request to Better Auth. */
export async function serveOAuthMetadata(request: Request): Promise<Response> {
  // Answer at request time. A prerendered copy would freeze the build's settings into the document.
  await connection();
  if (prototypeEnabled()) return new Response(null, { status: 404 });
  return householdAuth().handler(request);
}

export async function householdSession() {
  const jar = await cookies();
  if (!jar.has("printswarm.session_token") && !jar.has("__Secure-printswarm.session_token")) return null;
  return householdAuth().api.getSession({ headers: await headers() });
}
