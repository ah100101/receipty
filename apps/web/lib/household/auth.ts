import { betterAuth } from "better-auth/minimal";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { passkey } from "@better-auth/passkey";
import { cookies, headers } from "next/headers";
import { deviceDatabase } from "../device-store";
import { deviceOrigin } from "../printer-environment";
import { activeAttempt, attemptCookie, tables } from "./store";

function configureAuth() {
  const origin = new URL(deviceOrigin());
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.");
  if (
    origin.origin !== deviceOrigin() ||
    (origin.protocol !== "https:" && origin.hostname !== "localhost")
  )
    throw new Error("Household passkeys require a canonical HTTPS origin or localhost.");
  return betterAuth({
    appName: "Printswarm",
    secret,
    baseURL: origin.origin,
    trustedOrigins: [origin.origin],
    database: drizzleAdapter(deviceDatabase(), { provider: "pg", schema: tables, transaction: true }),
    advanced: { cookiePrefix: "printswarm" },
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
    ],
  });
}
let instance: ReturnType<typeof configureAuth> | undefined;
export const householdAuth = () => (instance ??= configureAuth());
export async function householdSession() {
  const jar = await cookies();
  if (!jar.has("printswarm.session_token") && !jar.has("__Secure-printswarm.session_token")) return null;
  return householdAuth().api.getSession({ headers: await headers() });
}
