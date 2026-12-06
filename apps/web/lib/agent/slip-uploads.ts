import { isDeepStrictEqual } from "node:util";
import { normalizeAgentImage, readMediaBytes } from "@/lib/media/media";
import { assertPrintableMediaOwnedBy, PrintDocumentRenderError } from "@/lib/print/render";
import {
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

/** Replaces `uploadIndex` image placeholders with concrete IDs. */
export function resolveUploadedDocument(document: UploadedPrintDocument, resolvedIds: readonly string[]): PrintDocument {
  const elements: PrintElement[] = document.elements.map((element) => {
    if (element.type !== "image") return element;
    const mediaId = element.mediaId ?? resolvedIds[element.uploadIndex!];
    return { type: "image", mediaId, alt: element.alt };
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
  const inlineBuffers = new Map<string, Buffer>();
  const inlineKeys: string[] = [];
  for (let index = 0; index < decoded.length; index++) {
    const normalized = await normalizeAgentImage(decoded[index]);
    if (!normalized.ok) throw new PrintDocumentRenderError(normalized.reason);
    const key = `inline:${index}`;
    inlineKeys.push(key);
    inlineBuffers.set(key, normalized.png);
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
      return incomingEl.mediaId === undefined || existingEl.mediaId === incomingEl.mediaId;
    }
    return isDeepStrictEqual(JSON.parse(JSON.stringify(existingEl)), JSON.parse(JSON.stringify(incomingEl)));
  });
}
