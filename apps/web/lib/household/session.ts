import { cache } from "react";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { fullModeEnabled } from "@/lib/environment";
import { householdAuth } from "./auth";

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

/** The signed-in person for a page of the full app. Not found outside full mode, and the home page when signed out. */
export async function requireFullModePerson() {
  if (!fullModeEnabled()) notFound();
  const session = await householdSession();
  if (!session) redirect("/");
  return { userId: session.user.id, name: session.user.name };
}
