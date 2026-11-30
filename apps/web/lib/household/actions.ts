"use server";
import { cookies } from "next/headers";
import { householdSession } from "./session";
import { and, eq, exists, isNull } from "drizzle-orm";
import { printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { fullModeEnabled, prototypeEnabled, serviceOrigin } from "@/lib/environment";
import { issueMemberInvitation } from "./claim-paper";
import { memberPrinters } from "./membership";
import { attemptCookie, leaveMembership, redeemClaim, startSignup, uuidPattern } from "./store";

export async function prepareSignup(id: string, secret: string, name: string) {
  if (
    prototypeEnabled() ||
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 80 ||
    typeof secret !== "string" ||
    !/^[\w-]{43}$/.test(secret) ||
    typeof id !== "string"
  )
    return false;
  if (await householdSession()) return false;
  const token = await startSignup(id, secret, name.trim());
  if (!token) return false;
  (await cookies()).set(attemptCookie, token, {
    httpOnly: true,
    secure: serviceOrigin().startsWith("https:"),
    sameSite: "strict",
    path: "/api/auth",
    maxAge: 300,
  });
  return true;
}

export async function confirmClaim(id: string, secret: string) {
  if (
    prototypeEnabled() ||
    typeof id !== "string" ||
    typeof secret !== "string" ||
    !/^[\w-]{43}$/.test(secret)
  )
    return null;
  const session = await householdSession();
  return session && redeemClaim(id, secret, { userId: session.user.id, sessionId: session.session.id });
}

export async function signInDestination() {
  const session = await householdSession();
  if (!session) return "/";
  const printers = await memberPrinters(session.user.id);
  if (printers.length !== 1) return "/account";
  // With one printer, full mode opens its private chat and service mode opens its console.
  return "/printers/" + printers[0].id + (fullModeEnabled() ? "" : "/console");
}

export async function printMemberInvite(periodId: string, requestId: string) {
  if (
    prototypeEnabled() ||
    typeof periodId !== "string" ||
    !uuidPattern.test(periodId) ||
    typeof requestId !== "string" ||
    !uuidPattern.test(requestId)
  )
    return false;
  const session = await householdSession();
  return !!session && issueMemberInvitation(periodId, session.user.id, requestId);
}

export async function leavePrinter(periodId: string) {
  if (prototypeEnabled() || typeof periodId !== "string" || !uuidPattern.test(periodId)) return false;
  const session = await householdSession();
  return !!session && leaveMembership(periodId, session.user.id);
}

export async function renamePrinter(id: string, name: string) {
  if (
    prototypeEnabled() ||
    typeof id !== "string" ||
    !uuidPattern.test(id) ||
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 48
  )
    return false;
  const session = await householdSession();
  if (!session) return false;
  const db = database();
  const changed = await db
    .update(printerOwnership)
    .set({ name: name.trim() })
    .where(
      and(
        eq(printerOwnership.id, id),
        isNull(printerOwnership.closedAt),
        exists(
          db
            .select()
            .from(printerMember)
            .where(and(eq(printerMember.periodId, printerOwnership.id), eq(printerMember.userId, session.user.id))),
        ),
      ),
    )
    .returning({ id: printerOwnership.id });
  return changed.length === 1;
}
