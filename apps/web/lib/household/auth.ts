import { betterAuth } from "better-auth/minimal";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { jwt } from "better-auth/plugins/jwt";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { passkey } from "@better-auth/passkey";
import { betterAuthTables } from "@/db/schema";
import { database } from "@/lib/database";
import { mcpEndpoint, serviceOrigin } from "@/lib/environment";
import { activeAttempt, attemptCookie } from "./store";

// This file keeps Better Auth configuration independent of Next.js request APIs.
// Helpers that read a Next.js request live in ./session.

/** The one permission an MCP client asks for: preview and print on the chosen printer, and read its own jobs. */
export const mcpPrintScope = "print";

function configureAuth() {
  const origin = new URL(serviceOrigin());
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.");
  return betterAuth({
    appName: "Receipty",
    secret,
    baseURL: origin.origin,
    trustedOrigins: [origin.origin],
    database: drizzleAdapter(database(), { provider: "pg", schema: betterAuthTables, transaction: true }),
    advanced: { cookiePrefix: "receipty" },
    onAPIError: { errorURL: "/connect/error" },
    // The JWT plugin exists only to sign MCP access tokens, so its own session-token route stays off.
    // Profiles change only through the app's save-profile action, which checks the photo is the
    // person's own, so Better Auth's update-user route stays off too.
    disabledPaths: ["/token", "/update-user"],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/passkey/verify-registration" || ctx.body?.createSession !== true) return;
        // Resolve eligibility before the adapter opens its transaction and reserves a DB connection.
        const pending = await activeAttempt(ctx.getCookie(attemptCookie) ?? undefined);
        if (!pending) throw new APIError("FORBIDDEN", { message: "Reopen a valid claim receipt." });
        return { context: { context: { householdSignup: pending } } };
      }),
    },
    plugins: [
      passkey({
        rpID: origin.hostname,
        rpName: "Receipty",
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
              throw new APIError("FORBIDDEN", { message: "Open a valid claim receipt first." });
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
              throw new APIError("FORBIDDEN", { message: "Reopen the claim receipt and try again." });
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

export function browserNavigationAuthorizeRequest(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.set("accept", "text/html");
  headers.set("sec-fetch-mode", "navigate");
  return new Request(request.url, { method: request.method, headers });
}
