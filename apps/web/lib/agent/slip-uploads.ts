import { isDeepStrictEqual } from "node:util";
import {
  maximumNormalizedAgentUploadTotalBytes,
  normalizeAgentImage,
  readMediaBytes,
  type NormalizeAgentImageOptions,
} from "@/lib/media/media";
import { assertPrintableMediaOwnedBy, PrintDocumentRenderError } from "@/lib/print/render";
import {
  canonicalImageRendering,
  printDocumentLimits,
  type PrintDocument,
  type PrintElement,
  type UploadedPrintDocument,
} from "@receipty/shared/print-document";

/** Decodes inline base64 slip uploads and enforces per-image and total byte budgets. */
export function decodeSlipUploads(document: UploadedPrintDocument, uploads: readonly string[]): Buffer[] {
  const referenced = new Set<number>();
  for (const element of document.elements) {
    if (element.type === "image" && element.uploadIndex !== undefined) {
      if (element.uploadIndex < 0 || element.uploadIndex >= uploads.length)
        throw new PrintDocumentRenderError("An image upload referenced by this receipt is missing.");
      referenced.add(element.uploadIndex);
    }
  }
  if (referenced.size !== uploads.length)
    throw new PrintDocumentRenderError("Uploaded image count does not match the receipt document.");
  const decoded: Buffer[] = [];
  let totalBytes = 0;
  for (const encoded of uploads) {
    const bytes = Buffer.from(encoded, "base64");
    if (!bytes.length) throw new PrintDocumentRenderError("An uploaded receipt image is empty.");
    if (bytes.length > printDocumentLimits.maximumAgentImageBytes)
      throw new PrintDocumentRenderError(
        `Each receipt image must be at most ${Math.round(printDocumentLimits.maximumAgentImageBytes / 1_000_000)} MB.`,
      );
    totalBytes += bytes.length;
    if (totalBytes > printDocumentLimits.maximumAgentUploadTotalBytes)
      throw new PrintDocumentRenderError("The images on this receipt exceed the total upload size limit.");
    decoded.push(bytes);
  }
  return decoded;
}

/** Computes strict pixel bounds for any upload referenced by a `rendering: "pixel"` element. */
export function uploadNormalizationOptions(document: UploadedPrintDocument, uploadIndex: number): NormalizeAgentImageOptions | undefined {
  const usesPixel = document.elements.some(
    (element) => element.type === "image" && element.uploadIndex === uploadIndex && element.rendering === "pixel",
  );
  if (!usesPixel) return undefined;
  const framed = (document.frame ?? "none") !== "none";
  return {
    strictPixel: {
      maxWidth: framed ? 516 : 544,
      maxHeight: framed ? 5940 : 5976,
    },
  };
}

/** Normalizes every decoded upload once while enforcing cumulative decoded byte budgets. */
export async function normalizeSlipUploads(
  document: UploadedPrintDocument,
  decoded: readonly Buffer[],
): Promise<{ png: Buffer; width: number; height: number }[]> {
  const normalizedImages: { png: Buffer; width: number; height: number }[] = [];
  let totalNormalizedBytes = 0;
  for (let index = 0; index < decoded.length; index++) {
    const normalized = await normalizeAgentImage(decoded[index], uploadNormalizationOptions(document, index));
    if (!normalized.ok) throw new PrintDocumentRenderError(normalized.reason);
    totalNormalizedBytes += normalized.png.length;
    if (totalNormalizedBytes > maximumNormalizedAgentUploadTotalBytes) {
      throw new PrintDocumentRenderError("The images on this receipt exceed the total decoded size limit.");
    }
    normalizedImages.push(normalized);
  }
  return normalizedImages;
}

/** Replaces `uploadIndex` image placeholders with concrete IDs. */
export function resolveUploadedDocument(document: UploadedPrintDocument, resolvedIds: readonly string[]): PrintDocument {
  const elements: PrintElement[] = document.elements.map((element) => {
    if (element.type !== "image") return element;
    const mediaId = element.mediaId ?? resolvedIds[element.uploadIndex!];
    const rendering = canonicalImageRendering(element.rendering);
    return { type: "image", mediaId, alt: element.alt, ...(rendering ? { rendering } : {}) };
  });
  return {
    version: document.version,
    theme: document.theme,
    ...(document.frame ? { frame: document.frame } : {}),
    elements,
  };
}

/**
 * Prepares an uploaded slip for ephemeral preview rendering without writing to Blob storage.
 * Validates every upload and existing mediaId cleanly.
 */
export async function resolvePreviewSlip(
  actor: { userId: string },
  document: UploadedPrintDocument,
  uploads: readonly string[],
): Promise<{ document: PrintDocument; readImageBytes: (mediaId: string) => Promise<Buffer> }> {
  const decoded = decodeSlipUploads(document, uploads);
  await assertPrintableMediaOwnedBy(actor, document);
  const normalizedImages = await normalizeSlipUploads(document, decoded);
  const inlineBuffers = new Map<string, Buffer>();
  const inlineKeys: string[] = [];
  for (let index = 0; index < normalizedImages.length; index++) {
    const key = `inline:${index}`;
    inlineKeys.push(key);
    inlineBuffers.set(key, normalizedImages[index].png);
  }
  return {
    document: resolveUploadedDocument(document, inlineKeys),
    readImageBytes: async (mediaId) => inlineBuffers.get(mediaId) ?? readMediaBytes(mediaId),
  };
}

/** Whether a retried uploaded slip matches an already-stored job for the same idempotency key. */
export function sameUploadedSlipStructure(existing: PrintDocument, incoming: UploadedPrintDocument): boolean {
  if (
    existing.version !== incoming.version ||
    existing.theme !== incoming.theme ||
    (existing.frame ?? "none") !== (incoming.frame ?? "none") ||
    existing.elements.length !== incoming.elements.length
  )
    return false;
  return incoming.elements.every((incomingEl, index) => {
    const existingEl = existing.elements[index];
    if (incomingEl.type === "image") {
      if (existingEl.type !== "image" || existingEl.alt !== incomingEl.alt) return false;
      if (canonicalImageRendering(existingEl.rendering) !== canonicalImageRendering(incomingEl.rendering)) return false;
      return incomingEl.mediaId === undefined || existingEl.mediaId === incomingEl.mediaId;
    }
    return isDeepStrictEqual(JSON.parse(JSON.stringify(existingEl)), JSON.parse(JSON.stringify(incomingEl)));
  });
}
