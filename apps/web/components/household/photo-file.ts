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

// The server keeps a camera photo's original at most 4096 dots on its long side, in one request under
// 4 MB (maximumOriginalSide and maximumOriginalBytes in lib/media/media.ts).
const maximumOriginalSide = 4096;
const maximumOriginalBytes = 4_000_000;

/**
 * The middle of a picture at 3:4, as the camera's viewfinder shows it, as a JPEG at most 4096 dots
 * tall. The camera saves, prints and shows this one crop.
 */
export async function portraitPhoto(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const cropWidth = Math.min(width, Math.round((height * 3) / 4));
  const cropHeight = Math.min(height, Math.round((width * 4) / 3));
  const scale = Math.min(1, maximumOriginalSide / cropHeight);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(cropWidth * scale);
  canvas.height = Math.round(cropHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not take the photo. Choose a photo instead.");
  context.drawImage(source, (width - cropWidth) / 2, (height - cropHeight) / 2, cropWidth, cropHeight, 0, 0, canvas.width, canvas.height);
  // A busy scene makes a big file, so the quality steps down until it fits in one upload.
  for (const quality of [0.9, 0.8, 0.7, 0.6]) {
    const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!jpeg) throw new Error("This browser could not take the photo. Try again.");
    if (jpeg.size <= maximumOriginalBytes) return jpeg;
  }
  throw new Error("This photo is too detailed to keep at full size. Try again.");
}

/** Keeps the full-size original of a photo just stored, so its slip can link to it. */
export async function uploadOriginal(original: Blob, photoMediaId: string): Promise<void> {
  const response = await fetch(`/media/${photoMediaId}/original`, {
    method: "PUT",
    body: original,
    headers: { "Content-Type": "image/jpeg" },
  });
  if (!response.ok) throw new Error("The full-size photo could not be saved. Try again.");
}

/** Stores the clip taken around a photo. Returns its media ID, or null when the clip could not be kept. */
export async function uploadClip(clip: Blob, photoMediaId: string): Promise<string | null> {
  const form = new FormData();
  form.set("clip", clip);
  form.set("photoMediaId", photoMediaId);
  return uploadClipAction(form);
}
