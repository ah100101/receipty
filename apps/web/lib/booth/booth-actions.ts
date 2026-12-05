"use server";
import { cookies } from "next/headers";
import { refresh, updateTag } from "next/cache";
import { aiAllowanceTag } from "@/lib/cache-tags";
import { fullModeEnabled, serviceOrigin } from "@/lib/environment";
import { messageAudienceSchema } from "@receipty/shared/message-audience";
import { fullModeMember } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { isPhotoChoice, type PhotoChoice } from "@/lib/media/media";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";
import type { BoothTone } from "./captions";
import { claimGuestAccess, deleteKeepsake, printBoothStrip, type BoothDestination, type PrintStripResult } from "./keepsakes";

const isDestination = (value: BoothDestination) =>
  value?.kind === "printer"
    ? isUuid(value.printerId)
    : value?.kind === "group" && isUuid(value.groupId) && messageAudienceSchema.safeParse(value.audience).success;

/** Prints the strip for three booth photos and keeps them as a keepsake. */
export async function printBoothStripAction(
  keepsakeId: string,
  destination: BoothDestination,
  partyPrinterId: string | null,
  tone: BoothTone | null,
  shots: PhotoChoice[],
): Promise<PrintStripResult> {
  const invalid = { outcome: "refused", reason: "This strip could not be printed." } as const;
  if (!isUuid(keepsakeId) || !isDestination(destination) || (partyPrinterId !== null && !isUuid(partyPrinterId))) return invalid;
  if (tone !== null && tone !== "Roast" && tone !== "Compliment") return invalid;
  if (!Array.isArray(shots) || !shots.every(isPhotoChoice)) return invalid;
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to print." };
  return printBoothStrip(member, keepsakeId, destination, partyPrinterId, tone, shots, {
    onUsageRecorded(ownershipPeriodId) {
      updateTag(aiAllowanceTag(ownershipPeriodId));
    },
  });
}

/**
 * Exchanges the paper's secret for a cookie that opens this keepsake for its first 48 hours. Setting the
 * cookie re-renders the page, which then shows the photos.
 */
export async function claimKeepsakeAccessAction(keepsakeId: string, secret: string): Promise<boolean> {
  if (!fullModeEnabled() || !isUuid(keepsakeId) || !hasRandomSecretShape(secret)) return false;
  const cookie = await claimGuestAccess(keepsakeId, secret);
  if (!cookie) return false;
  (await cookies()).set(cookie.name, cookie.value, {
    expires: cookie.expires,
    httpOnly: true,
    sameSite: "lax",
    secure: serviceOrigin().startsWith("https:"),
    path: "/",
  });
  return true;
}

/** Deletes the person's own keepsake photos early, then refreshes the page. False when there was nothing of theirs to delete. */
export async function deleteKeepsakeAction(keepsakeId: string): Promise<boolean> {
  const member = await fullModeMember();
  if (!member || !isUuid(keepsakeId)) return false;
  const deleted = await deleteKeepsake(member, keepsakeId);
  if (deleted) refresh();
  return deleted;
}
