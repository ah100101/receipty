"use server";
import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { householdSession } from "./session";
import { fullModeEnabled, printerHomePath, serviceOrigin } from "@/lib/environment";
import { issueMemberInvitation } from "./claim-paper";
import { cleanDisplayName } from "./display-name";
import { memberPrinters } from "./membership";
import type { PrinterIdentity, QuietHours } from "./printer-identity";
import { savePrinterIdentity, saveQuietHours } from "./printer-settings";
import { saveProfile } from "./profile";
import { finishWelcome } from "./welcome";
import { attemptCookie, leaveMembership, redeemClaim, startSignup, uuidPattern } from "./store";

export async function prepareSignup(id: string, secret: string, name: string) {
  const displayName = cleanDisplayName(name);
  if (!displayName || typeof secret !== "string" || !/^[\w-]{43}$/.test(secret) || typeof id !== "string") return false;
  if (await householdSession()) return false;
  const token = await startSignup(id, secret, displayName);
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
  // A new owner names the printer first. A member who joins by invitation goes straight to it.
  redirect(
    redeemed.joinedByInvitation ? printerHomePath(redeemed.printerId) : `/printers/${redeemed.printerId}/welcome`,
  );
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
  return printerHomePath(printers[0].id);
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

/**
 * Ends the welcome step with the identity the person chose, or null to keep the generated one, and
 * opens the printer. Returns only when it could not finish.
 */
export async function finishWelcomeAction(printerId: string, identity: PrinterIdentity | null) {
  if (
    typeof printerId !== "string" ||
    !uuidPattern.test(printerId) ||
    (identity !== null &&
      (typeof identity?.name !== "string" ||
        typeof identity.voice !== "string" ||
        typeof identity.icon !== "string" ||
        typeof identity.color !== "string"))
  )
    return { reason: "Could not save this printer." };
  const session = await householdSession();
  if (!session) redirect("/");
  const refusal = await finishWelcome({ userId: session.user.id }, printerId, identity);
  if (refusal) return refusal;
  refresh();
  redirect(printerHomePath(printerId));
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

/** Saves the person's display name and, when they chose one, their new profile photo. Photos are part of full mode. */
export async function saveProfileAction(name: string, photoMediaId: string | null): Promise<boolean> {
  const displayName = cleanDisplayName(name);
  const photoChosen = photoMediaId !== null;
  if (!displayName || (photoChosen && (!fullModeEnabled() || typeof photoMediaId !== "string" || !uuidPattern.test(photoMediaId))))
    return false;
  const session = await householdSession();
  if (!session || !(await saveProfile({ userId: session.user.id }, displayName, photoMediaId))) return false;
  refresh();
  return true;
}
