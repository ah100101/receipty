"use server";
import { refresh, updateTag } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { memberPrintersTag, printerTag, userProfileTag } from "@/lib/cache-tags";
import { householdSession, signInDestination, signInPath } from "./session";
import { fullModeEnabled, printerHomePath, serviceOrigin } from "@/lib/environment";
import { unprintableTextRefusal } from "@/lib/print/render";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";
import { issueMemberInvitation } from "./claim-paper";
import { cleanDisplayName } from "./display-name";
import type { PrinterIdentity, QuietHours } from "@receipty/shared/printer-identity";
import { savePrinterIdentity, saveQuietHours } from "./printer-settings";
import { expiredPictureRefusal } from "@/lib/media/media";
import { saveProfile } from "./profile";
import { finishWelcome } from "./welcome";
import { attemptCookie, leaveMembership, redeemClaim, startSignup, type ClaimRefusalReason } from "./store";
import { isUuid } from "@/lib/uuid";

const printerNotSaved = { reason: "Could not save this printer." };

/**
 * Lets someone holding a claim slip or member invitation create a passkey under their display name.
 * Null when they can create it now. Otherwise why not.
 */
export async function prepareSignup(id: string, secret: string, name: string): Promise<{ reason: string } | null> {
  const unavailable = { reason: "This receipt has expired or was already used. Get a new one from the printer, then scan it." };
  const displayName = cleanDisplayName(name);
  if (!displayName || !hasRandomSecretShape(secret) || typeof id !== "string") return unavailable;
  if (await householdSession()) return { reason: "You are already signed in. Reload the page to continue." };
  const refusal = await unprintableTextRefusal(displayName, "this name");
  if (refusal) return refusal;
  const token = await startSignup(id, secret, displayName);
  if (!token) return unavailable;
  (await cookies()).set(attemptCookie, token, {
    httpOnly: true,
    secure: serviceOrigin().startsWith("https:"),
    sameSite: "strict",
    path: "/api/auth",
    maxAge: 300,
  });
  return null;
}

/**
 * Redeems a claim slip or a member invitation for the signed-in person, then opens the printer with the
 * navigation refreshed to list it. Returns the refusal reason only when the slip cannot be used.
 */
export async function confirmClaim(id: string, secret: string): Promise<{ reason: ClaimRefusalReason } | void> {
  if (typeof id !== "string" || !hasRandomSecretShape(secret)) return { reason: "invalid_code" };
  const session = await householdSession();
  if (!session) return { reason: "session_expired" };
  const result = await redeemClaim(id, secret, { userId: session.user.id, sessionId: session.session.id });
  if (result.outcome === "refused") return { reason: result.reason };
  updateTag(memberPrintersTag(session.user.id));
  updateTag(printerTag(result.printerId));
  refresh();
  // A new owner names the printer first. A member who joins by invitation goes straight to it.
  redirect(
    result.joinedByInvitation ? printerHomePath(result.printerId) : `/printers/${result.printerId}/welcome`,
  );
}

/** After a passkey sign-in, opens the person's start page (or validated return path) with the navigation refreshed. */
export async function openStartPage(nextPath?: string | null): Promise<never> {
  refresh();
  redirect(await signInDestination(nextPath));
}

export async function printMemberInvite(periodId: string, requestId: string) {
  if (!isUuid(periodId) || !isUuid(requestId)) return false;
  const session = await householdSession();
  return !!session && issueMemberInvitation(periodId, session.user.id, requestId);
}

/** Leaves a printer, then opens the account page with the navigation refreshed. Returns only when the person could not leave. */
export async function leavePrinter(periodId: string): Promise<void> {
  if (!isUuid(periodId)) return;
  const session = await householdSession();
  if (!session || !(await leaveMembership(periodId, session.user.id))) return;
  updateTag(memberPrintersTag(session.user.id));
  updateTag(printerTag(periodId));
  refresh();
  redirect("/account");
}

/**
 * Saves a printer's name, icon, color and voice for one of its members. Null when saved. Otherwise why
 * not. The navigation shows them, so the page refreshes.
 */
export async function savePrinterIdentityAction(printerId: string, identity: PrinterIdentity): Promise<{ reason: string } | null> {
  if (!isUuid(printerId) || typeof identity?.name !== "string" || typeof identity.voice !== "string") return printerNotSaved;
  const session = await householdSession();
  if (!session) return { reason: "Sign in again to change this printer." };
  const refusal = await savePrinterIdentity({ userId: session.user.id }, printerId, identity);
  if (refusal) return refusal;
  updateTag(printerTag(printerId));
  refresh();
  return null;
}

/**
 * Ends the welcome step with the identity the person chose, or null to keep the generated one, and
 * opens the printer. Returns only when it could not finish.
 */
export async function finishWelcomeAction(printerId: string, identity: PrinterIdentity | null) {
  if (
    !isUuid(printerId) ||
    (identity !== null &&
      (typeof identity?.name !== "string" ||
        typeof identity.voice !== "string" ||
        typeof identity.icon !== "string" ||
        typeof identity.color !== "string"))
  )
    return printerNotSaved;
  const session = await householdSession();
  if (!session) redirect(signInPath);
  const refusal = await finishWelcome({ userId: session.user.id }, printerId, identity);
  if (refusal) return refusal;
  updateTag(printerTag(printerId));
  refresh();
  redirect(printerHomePath(printerId));
}

/** Sets a printer's quiet hours, or clears them with null. Null when saved, and then the page refreshes. Otherwise why not. */
export async function saveQuietHoursAction(printerId: string, quietHours: QuietHours | null): Promise<{ reason: string } | null> {
  if (
    !isUuid(printerId) ||
    (quietHours !== null &&
      (typeof quietHours?.start !== "string" || typeof quietHours.end !== "string" || typeof quietHours.timeZone !== "string"))
  )
    return { reason: "These quiet hours are not valid." };
  const session = await householdSession();
  if (!session) return { reason: "Sign in again to save quiet hours." };
  const refusal = await saveQuietHours({ userId: session.user.id }, printerId, quietHours);
  if (refusal) return refusal;
  refresh();
  return null;
}

/**
 * Saves the person's display name and, when they chose one, their new profile photo. Photos are part of
 * full mode. Null when saved. Otherwise why not.
 */
export async function saveProfileAction(name: string, photoMediaId: string | null): Promise<{ reason: string } | null> {
  const profileNotSaved = { reason: "Could not save your profile." };
  const displayName = cleanDisplayName(name);
  if (!displayName || (photoMediaId !== null && (!fullModeEnabled() || !isUuid(photoMediaId)))) return profileNotSaved;
  const session = await householdSession();
  if (!session) return { reason: "Sign in again to save your profile." };
  const refusal = await unprintableTextRefusal(displayName, "this name");
  if (refusal) return refusal;
  if (!(await saveProfile({ userId: session.user.id }, displayName, photoMediaId))) return expiredPictureRefusal;
  updateTag(userProfileTag(session.user.id));
  refresh();
  return null;
}
