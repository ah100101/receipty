import { uploadClipAction, uploadPhotoAction } from "@/lib/media/media-actions";
import type { PhotoKind } from "@/lib/media/media";

/** Shrinks a photo in the browser to a JPEG at most 1280 dots on its long side, the size the server keeps. */
async function shrinkPhoto(photo: Blob): Promise<Blob> {
  if (!photo.type.startsWith("image/")) throw new Error("Choose a photo.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(photo);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    throw new Error("This browser cannot open that photo. Try another.");
  }
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare photos.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!jpeg) throw new Error("This photo could not be prepared.");
  return jpeg;
}

/** Shrinks and stores a photo for the use `kind` names. Returns its media ID. */
export async function uploadPhoto(photo: Blob, kind: PhotoKind): Promise<string> {
  const form = new FormData();
  form.set("photo", await shrinkPhoto(photo));
  form.set("kind", kind);
  const mediaId = await uploadPhotoAction(form);
  if (!mediaId) throw new Error("This photo could not be saved. Try again.");
  return mediaId;
}

/** Stores the clip taken around a photo. Returns its media ID, or null when the clip could not be kept. */
export async function uploadClip(clip: Blob, photoMediaId: string): Promise<string | null> {
  const form = new FormData();
  form.set("clip", clip);
  form.set("photoMediaId", photoMediaId);
  return uploadClipAction(form);
}
