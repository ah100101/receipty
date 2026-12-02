"use server";
import { fullModeMember } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { printPhotoOnOwnPrinter, type PrintPhotoResult } from "./camera";
import { isPhotoChoice, isPhotoKind, savePhoto, saveClip, type PhotoChoice } from "./media";

/** Stores a photo the person took or picked, for the use its `kind` names. Returns its media ID. */
export async function uploadPhotoAction(form: FormData): Promise<string | null> {
  const photo = form.get("photo");
  const kind = form.get("kind");
  if (!(photo instanceof Blob) || !isPhotoKind(kind)) return null;
  const member = await fullModeMember();
  return member && savePhoto(member, photo, kind);
}

/** Stores the short clip taken around one of the person's photos. Returns its media ID. */
export async function uploadClipAction(form: FormData): Promise<string | null> {
  const clip = form.get("clip");
  const photoMediaId = form.get("photoMediaId");
  if (!(clip instanceof Blob) || !isUuid(photoMediaId)) return null;
  const member = await fullModeMember();
  return member && saveClip(member, photoMediaId, clip);
}

/** Prints a photo on one of the person's own printers. */
export async function printPhotoAction(
  printerId: string,
  photo: PhotoChoice,
  idempotencyKey: string,
): Promise<PrintPhotoResult> {
  if (!isUuid(printerId) || !isPhotoChoice(photo) || !isUuid(idempotencyKey))
    return { outcome: "refused", reason: "This photo could not be printed." };
  const member = await fullModeMember();
  if (!member) return { outcome: "refused", reason: "Sign in again to print." };
  return printPhotoOnOwnPrinter(member, printerId, photo, idempotencyKey);
}
