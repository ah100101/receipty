"use server";
import { cookies } from "next/headers";
import { householdSession } from "./auth";
import {
  attemptCookie,
  leaveMembership,
  memberPrinters,
  redeemClaim,
  startSignup,
  tables,
  uuidPattern,
} from "./store";
import { issueMemberInvitation } from "./claim-paper";
import { deviceOrigin, prototypeEnabled } from "../printer-environment";
import { deviceDatabase } from "../device-store";
import { and, eq, exists, isNull } from "drizzle-orm";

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
    secure: deviceOrigin().startsWith("https:"),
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
  return printers.length === 1 ? "/printers/" + printers[0].id + "/console" : "/account";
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
  const { period, membership } = tables;
  const db = deviceDatabase();
  const changed = await db
    .update(period)
    .set({ name: name.trim() })
    .where(
      and(
        eq(period.id, id),
        isNull(period.closedAt),
        exists(
          db
            .select()
            .from(membership)
            .where(and(eq(membership.periodId, period.id), eq(membership.userId, session.user.id))),
        ),
      ),
    )
    .returning({ id: period.id });
  return changed.length === 1;
}
