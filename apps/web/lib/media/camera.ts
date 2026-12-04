import type { PrintDocument } from "@receipty/shared/print-document";
import { submitPrintJobAsMember } from "@/lib/print/submit";
import { ownUnexpiredPhoto, photoElement, type PhotoChoice } from "./media";

export type PrintPhotoResult = { outcome: "printed" } | { outcome: "refused"; reason: string };

/** Prints a photo the person took on one of their own printers. A repeated key prints it once. */
export async function printPhotoOnOwnPrinter(
  actor: { userId: string; name: string },
  ownershipPeriodId: string,
  photo: PhotoChoice,
  idempotencyKey: string,
): Promise<PrintPhotoResult> {
  const keptPhoto = await ownUnexpiredPhoto(actor, photo);
  if (!keptPhoto) return { outcome: "refused", reason: "This photo has expired. Take it again." };
  const document: PrintDocument = {
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: "Camera" },
      { type: "caption", text: `From ${actor.name}` },
      { type: "divider" },
      photoElement(photo, `Photo from ${actor.name}`, keptPhoto.fullSizeKept),
    ],
  };
  const result = await submitPrintJobAsMember(actor, ownershipPeriodId, { document, idempotencyKey });
  if (!result) return { outcome: "refused", reason: "You are no longer at this printer." };
  if (result.outcome === "idempotency_key_reused") return { outcome: "refused", reason: "Take the photo again to print it." };
  return { outcome: "printed" };
}
