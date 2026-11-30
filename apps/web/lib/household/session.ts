import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { fullModeEnabled, prototypeEnabled } from "@/lib/environment";
import { householdAuth } from "./auth";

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

/** The signed-in person, for the actions of the full app. Null when signed out or not in full mode. */
export async function fullModeMember() {
  if (prototypeEnabled() || !fullModeEnabled()) return null;
  const session = await householdSession();
  return session && { userId: session.user.id, name: session.user.name };
}
