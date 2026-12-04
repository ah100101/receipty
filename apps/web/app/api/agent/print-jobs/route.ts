import { inArray } from "drizzle-orm";
import { z } from "zod";
import { media } from "@/db/schema";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import {
  assertExistingMediaOwned,
  decodeSlipUploads,
  resolveUploadedDocument,
  sameUploadedSlipStructure,
} from "@/lib/agent/slip-uploads";
import { database } from "@/lib/database";
import { deleteMediaFiles, normalizeAgentImage, saveAgentImage } from "@/lib/media/media";
import { printDocumentLimits, uploadedPrintDocumentSchema } from "@receipty/shared/print-document";
import { noStore, problem, renderProblem } from "@/lib/print/http";
import { isCallerAuthorized } from "@/lib/print/jobs";
import { serializeJobView } from "@/lib/print/mcp";
import { PrintDocumentRenderError } from "@/lib/print/render";
import { findMemberPrintJobByKey, submitPrintJobAsMember, type SubmitPrintJobResult } from "@/lib/print/submit";

const printRequestSchema = actingMemberSchema.extend({
  document: uploadedPrintDocumentSchema,
  uploads: z.array(z.string().min(1)).max(printDocumentLimits.maximumImagesPerDocument).default([]),
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,255}$/),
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

  const authorized = await isCallerAuthorized(database(), { userId, ownershipPeriodId, printerGrantId: null });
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
  let canonicalDocument: ReturnType<typeof resolveUploadedDocument>;
  try {
    const decoded = decodeSlipUploads(document, uploads);
    await assertExistingMediaOwned({ userId }, document);
    // Validate every uploaded image before persisting any of them to Blob storage.
    for (const bytes of decoded) {
      const checked = await normalizeAgentImage(bytes);
      if (!checked.ok) throw new PrintDocumentRenderError(checked.reason);
    }
    for (const bytes of decoded) {
      const saved = await saveAgentImage({ userId }, bytes);
      if (!saved.ok) throw new PrintDocumentRenderError(saved.reason);
      savedMediaIds.push(saved.mediaId);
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
