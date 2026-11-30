"use server";
import { cookies } from "next/headers";
import { householdSession } from "./session";
import { fullModeEnabled, prototypeEnabled, serviceOrigin } from "@/lib/environment";
import { issueMemberInvitation } from "./claim-paper";
import { memberPrinters } from "./membership";
import type { PrinterIdentity, QuietHours } from "./printer-identity";
import { savePrinterIdentity, saveQuietHours } from "./printer-settings";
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

/** Saves a printer's name, icon, colour and voice for one of its members. */
export async function savePrinterIdentityAction(printerId: string, identity: PrinterIdentity): Promise<boolean> {
  if (
    prototypeEnabled() ||
    typeof printerId !== "string" ||
    !uuidPattern.test(printerId) ||
    typeof identity?.name !== "string" ||
    typeof identity.voice !== "string"
  )
    return false;
  const session = await householdSession();
  return !!session && savePrinterIdentity({ userId: session.user.id }, printerId, identity);
}

/** Sets a printer's quiet hours, or clears them with null. */
export async function saveQuietHoursAction(printerId: string, quietHours: QuietHours | null): Promise<boolean> {
  if (
    prototypeEnabled() ||
    typeof printerId !== "string" ||
    !uuidPattern.test(printerId) ||
    (quietHours !== null &&
      (typeof quietHours?.start !== "string" || typeof quietHours.end !== "string" || typeof quietHours.timeZone !== "string"))
  )
    return false;
  const session = await householdSession();
  return !!session && saveQuietHours({ userId: session.user.id }, printerId, quietHours);
}
