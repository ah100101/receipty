import { z } from "zod";
import { actingMemberSchema, withAgentMember } from "@/lib/agent/http";
import { noStore, problem } from "@/lib/http";
import { normalizeAgentImage, saveNormalizedAgentImage } from "@/lib/media/media";
import { printDocumentLimits } from "@receipty/shared/print-document";

const saveSlipImageRequestSchema = actingMemberSchema.extend({
  imageBase64: z.string().min(1),
});

/** Normalizes and stores one workspace image for this member so it can be referenced by mediaId on a receipt. */
export async function POST(request: Request) {
  return withAgentMember(request, saveSlipImageRequestSchema, async ({ imageBase64 }, person) => {
    const bytes = Buffer.from(imageBase64, "base64");
    if (!bytes.length) return problem(422, "Unprocessable Content", { detail: "The image file is empty." });
    if (bytes.length > printDocumentLimits.maximumAgentImageBytes) {
      return problem(422, "Unprocessable Content", {
        detail: `Each receipt image must be at most ${Math.round(printDocumentLimits.maximumAgentImageBytes / 1_000_000)} MB.`,
      });
    }
    const normalized = await normalizeAgentImage(bytes);
    if (!normalized.ok) return problem(422, "Unprocessable Content", { detail: normalized.reason });
    const mediaId = await saveNormalizedAgentImage(person, normalized);
    return Response.json(
      { mediaId, width: normalized.width, height: normalized.height },
      { status: 201, headers: noStore },
    );
  });
}
