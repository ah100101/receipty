"use server";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { householdSession } from "./session";
import { fullModeEnabled, serviceOrigin } from "@/lib/environment";
import { issueMemberInvitation } from "./claim-paper";
import { memberPrinters } from "./membership";
import type { PrinterIdentity, QuietHours } from "./printer-identity";
import { savePrinterIdentity, saveQuietHours } from "./printer-settings";
import { attemptCookie, leaveMembership, redeemClaim, startSignup, uuidPattern } from "./store";

export async function prepareSignup(id: string, secret: string, name: string) {
  if (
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

/**
 * Redeems a claim slip or a member invitation for the signed-in person, then opens the printer with the
 * navigation refreshed to list it. Returns only when the slip cannot be used.
 */
export async function confirmClaim(id: string, secret: string): Promise<void> {
  if (typeof id !== "string" || typeof secret !== "string" || !/^[\w-]{43}$/.test(secret)) return;
  const session = await householdSession();
  if (!session) return;
  const redeemed = await redeemClaim(id, secret, { userId: session.user.id, sessionId: session.session.id });
  if (!redeemed) return;
  refresh();
  // A new owner names the printer first. A member who joins by invitation goes straight to its console.
  redirect("/printers/" + redeemed.printerId + (redeemed.joinedByInvitation ? "/console" : "/welcome"));
}

/** After a passkey sign-in, opens the person's start page with the navigation refreshed for them. */
export async function openStartPage(): Promise<never> {
  refresh();
  redirect(await signInDestination());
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
  if (typeof periodId !== "string" || !uuidPattern.test(periodId)) return false;
  const session = await householdSession();
  return !!session && leaveMembership(periodId, session.user.id);
}

/** Saves a printer's name, icon, colour and voice for one of its members. The navigation shows them, so the page refreshes. */
export async function savePrinterIdentityAction(printerId: string, identity: PrinterIdentity): Promise<boolean> {
  if (
    typeof printerId !== "string" ||
    !uuidPattern.test(printerId) ||
    typeof identity?.name !== "string" ||
    typeof identity.voice !== "string"
  )
    return false;
  const session = await householdSession();
  if (!session || !(await savePrinterIdentity({ userId: session.user.id }, printerId, identity))) return false;
  refresh();
  return true;
}

/** Sets a printer's quiet hours, or clears them with null. */
export async function saveQuietHoursAction(printerId: string, quietHours: QuietHours | null): Promise<boolean> {
  if (
    typeof printerId !== "string" ||
    !uuidPattern.test(printerId) ||
    (quietHours !== null &&
      (typeof quietHours?.start !== "string" || typeof quietHours.end !== "string" || typeof quietHours.timeZone !== "string"))
  )
    return false;
  const session = await householdSession();
  return !!session && saveQuietHours({ userId: session.user.id }, printerId, quietHours);
}
