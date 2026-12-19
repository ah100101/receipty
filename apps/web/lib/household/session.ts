import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { fullModeEnabled, printerHomePath } from "@/lib/environment";
import { householdAuth } from "./auth";
import { cachedMemberPrinters } from "@/lib/cached-reads";

/** OAuth discovery documents live at fixed addresses outside /api/auth. Their routes hand the request to Better Auth. */
export async function serveOAuthMetadata(request: Request): Promise<Response> {
  // Answer at request time. A prerendered copy would freeze the build's settings into the document.
  await connection();
  return householdAuth().handler(request);
}

/** The signed-in session, or null. The navigation and the page both ask, so one request reads it once. */
export const householdSession = cache(async () => {
  const jar = await cookies();
  if (!jar.has("receipty.session_token") && !jar.has("__Secure-receipty.session_token")) return null;
  return householdAuth().api.getSession({ headers: await headers() });
});

/** The signed-in person, for the actions of the full app. Null when signed out or not in full mode. */
export async function fullModeMember() {
  if (!fullModeEnabled()) return null;
  const session = await householdSession();
  return session && { userId: session.user.id, name: session.user.name };
}

/** Where someone signed out goes when a page needs them signed in. */
export const signInPath = "/sign-in";

/** Keeps only safe same-origin relative app paths for post-sign-in redirects. Strips any fragment. */
export function safeNextPath(raw: string | string[] | null | undefined): string | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate !== "string") return null;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  const withoutFragment = trimmed.split("#", 1)[0];
  if (!withoutFragment || withoutFragment === signInPath || withoutFragment.startsWith(signInPath + "?")) return null;
  if (withoutFragment.startsWith("/api/")) return null;
  try {
    const parsed = new URL(withoutFragment, "https://receipty.local");
    if (parsed.origin !== "https://receipty.local") return null;
    return parsed.pathname + parsed.search;
  } catch {
    return null;
  }
}

export function signInUrl(nextPath?: string | null): string {
  const safe = safeNextPath(nextPath);
  return safe ? `${signInPath}?next=${encodeURIComponent(safe)}` : signInPath;
}

/** The signed-in person for a page of the full app. Not found outside full mode, and the sign-in page when signed out. */
export async function requireFullModePerson(nextPath?: string) {
  if (!fullModeEnabled()) notFound();
  const session = await householdSession();
  if (!session) redirect(signInUrl(nextPath));
  return { userId: session.user.id, name: session.user.name, photoMediaId: session.user.image ?? null };
}

/** Passkey additions require a session created within the last 10 minutes (matched by auth.ts). */
export function isSessionFreshForPasskey(sessionCreatedAt: Date): boolean {
  return Date.now() - sessionCreatedAt.getTime() <= 10 * 60_000;
}

/** Where a person lands after signing in: a validated return path if given, else their sole printer or account. Home when signed out. */
export async function signInDestination(nextPath?: string | null) {
  const session = await householdSession();
  if (!session) return "/";
  const requested = safeNextPath(nextPath);
  if (requested) return requested;
  const printers = await cachedMemberPrinters(session.user.id);
  if (printers.length !== 1) return "/account";
  return printerHomePath(printers[0].id);
}
