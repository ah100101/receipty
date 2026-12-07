import { inArray } from "drizzle-orm";
import { z } from "zod";
import { media } from "@/db/schema";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { decodeSlipUploads, resolveUploadedDocument, sameUploadedSlipStructure } from "@/lib/agent/slip-uploads";
import { database } from "@/lib/database";
import {
  deleteMediaFiles,
  normalizeAgentImage,
  readMediaBytes,
  saveNormalizedAgentImage,
} from "@/lib/media/media";
import { idempotencyKeySchema, uploadedPrintDocumentSchema } from "@receipty/shared/print-document";
import { renderProblem } from "@/lib/print/http";
import { noStore, problem } from "@/lib/http";
import { isCallerAuthorized, memberPrintCaller, serializeJobView } from "@/lib/print/jobs";
import { assertPrintableMediaOwnedBy, PrintDocumentRenderError } from "@/lib/print/render";
import { findMemberPrintJobByKey, submitPrintJobAsMember, type SubmitPrintJobResult } from "@/lib/print/submit";

const printRequestSchema = actingMemberSchema.extend({
  document: uploadedPrintDocumentSchema,
  uploads: z.array(z.string().min(1)).default([]),
  idempotencyKey: idempotencyKeySchema,
});

async function cleanupUploadedMedia(mediaIds: string[]) {
  if (!mediaIds.length) return;
  await deleteMediaFiles(mediaIds).catch(() => undefined);
  await database()
    .delete(media)
    .where(inArray(media.id, mediaIds))
    .catch(() => undefined);
}

/** Prints a document for a person on their own printer, on behalf of the built-in agent. */
export async function POST(request: Request) {
  const printRequest = await readAgentServiceRequest(request, printRequestSchema);
  if (printRequest instanceof Response) return printRequest;
  const { userId, ownershipPeriodId, document, uploads, idempotencyKey } = printRequest;

  const authorized = await isCallerAuthorized(database(), memberPrintCaller({ userId, ownershipPeriodId }));
  if (!authorized) return notAMember();

  // Check for an earlier submission with this idempotency key before storing any new image blobs.
  if (uploads.length > 0) {
    const earlier = await findMemberPrintJobByKey({ userId }, ownershipPeriodId, idempotencyKey);
    if (earlier) {
      if (earlier.document && sameUploadedSlipStructure(earlier.document, document)) {
        return Response.json(
          { ...serializeJobView(earlier), document: earlier.document },
          { status: 200, headers: noStore },
        );
      }
      return problem(409, "Conflict", { detail: "This idempotency key was already used with a different document." });
    }
  }

  const savedMediaIds: string[] = [];
  const uploadedBytes = new Map<string, Buffer>();
  let canonicalDocument: ReturnType<typeof resolveUploadedDocument>;
  try {
    const decoded = decodeSlipUploads(document, uploads);
    await assertPrintableMediaOwnedBy({ userId }, document);
    // Normalize every uploaded image once before persisting any of them to Blob storage.
    const normalizedImages: { png: Buffer; width: number; height: number }[] = [];
    for (const bytes of decoded) {
      const normalized = await normalizeAgentImage(bytes);
      if (!normalized.ok) throw new PrintDocumentRenderError(normalized.reason);
      normalizedImages.push(normalized);
    }
    for (const normalized of normalizedImages) {
      const mediaId = await saveNormalizedAgentImage({ userId }, normalized);
      savedMediaIds.push(mediaId);
      uploadedBytes.set(mediaId, normalized.png);
    }
    canonicalDocument = resolveUploadedDocument(document, savedMediaIds);
  } catch (error) {
    await cleanupUploadedMedia(savedMediaIds);
    return renderProblem(error);
  }

  let result: SubmitPrintJobResult | null;
  try {
    result = await submitPrintJobAsMember({ userId }, ownershipPeriodId, {
      document: canonicalDocument,
      idempotencyKey,
      readImageBytes: uploadedBytes.size
        ? async (mediaId) => uploadedBytes.get(mediaId) ?? readMediaBytes(mediaId)
        : undefined,
    });
  } catch (error) {
    await cleanupUploadedMedia(savedMediaIds);
    return renderProblem(error);
  }
  if (!result) {
    await cleanupUploadedMedia(savedMediaIds);
    return notAMember();
  }
  if (result.outcome === "idempotency_key_reused") {
    await cleanupUploadedMedia(savedMediaIds);
    if (uploads.length > 0) {
      const winner = await findMemberPrintJobByKey({ userId }, ownershipPeriodId, idempotencyKey);
      if (winner?.document && sameUploadedSlipStructure(winner.document, document)) {
        return Response.json(
          { ...serializeJobView(winner), document: winner.document },
          { status: 200, headers: noStore },
        );
      }
    }
    return problem(409, "Conflict", { detail: "This idempotency key was already used with a different document." });
  }
  return Response.json(
    { ...serializeJobView(result.printJob), document: canonicalDocument },
    {
      status: result.outcome === "created" ? 201 : 200,
      headers: noStore,
    },
  );
}
