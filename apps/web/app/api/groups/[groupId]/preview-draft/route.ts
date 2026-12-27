import { z } from "zod";
import { fullModeEnabled } from "@/lib/environment";
import { readGroup } from "@/lib/household/groups";
import {
  composeGroupPrintDocument,
  extractDocumentDisclosures,
  resolveAudience,
} from "@/lib/household/messages";
import { householdSession } from "@/lib/household/session";
import { noStore } from "@/lib/http";
import {
  assertPrintableMediaOwnedBy,
  encodePng,
  PrintDocumentRenderError,
  renderPrintDocument,
} from "@/lib/print/render";
import { isUuid } from "@/lib/uuid";
import { messageAudienceSchema } from "@receipty/shared/message-audience";
import { printDocumentSchema } from "@receipty/shared/print-document";

const previewDraftRequestSchema = z.object({
  audience: messageAudienceSchema,
  document: printDocumentSchema,
});

// Deterministic hex-letter UUID placeholder so QR byte-mode encoding matches real UUIDs identically in paper height.
const previewReplyMessageId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

/**
 * Resolves where an Eve group-receipt draft will go, renders its exact thermal preview PNG (with
 * server-prepended attribution and reply QR), and extracts hidden text / QR URL disclosures.
 * Nothing is stored or printed.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/groups/[groupId]/preview-draft">) {
  if (!fullModeEnabled()) return new Response(null, { status: 404, headers: noStore });
  const { groupId } = await params;
  if (!isUuid(groupId)) return Response.json({ destination: null }, { status: 400, headers: noStore });
  const session = await householdSession();
  if (!session) return Response.json({ destination: null }, { status: 401, headers: noStore });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ destination: null }, { status: 400, headers: noStore });
  }
  const parsed = previewDraftRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { destination: null, refusal: parsed.error.issues[0]?.message ?? "This receipt draft is not valid." },
      { status: 422, headers: noStore },
    );
  }

  const { audience, document } = parsed.data;
  const actor = { userId: session.user.id };
  const group = await readGroup(actor, groupId);
  if (!group) return Response.json({ destination: null }, { headers: noStore });
  const { addressedTo, destinations, audienceLabel } = resolveAudience(group, audience);
  if (!destinations.length || (audience.kind === "person" && !addressedTo)) {
    return Response.json({ destination: null }, { headers: noStore });
  }

  const destination = {
    groupName: group.name,
    audienceLabel,
    printerCount: destinations.length,
  };
  const disclosures = extractDocumentDisclosures(document.elements);

  const composed = composeGroupPrintDocument({
    messageId: previewReplyMessageId,
    senderName: session.user.name,
    audienceLabel,
    forOnePerson: Boolean(addressedTo),
    body: document,
  });
  const checked = printDocumentSchema.safeParse(composed);
  if (!checked.success) {
    return Response.json(
      {
        destination,
        disclosures,
        refusal: checked.error.issues[0]?.message ?? "This receipt exceeds the document limits.",
      },
      { headers: noStore },
    );
  }

  try {
    await assertPrintableMediaOwnedBy(actor, document);
    const rendered = await renderPrintDocument(composed);
    const png = await encodePng(rendered);
    return Response.json(
      {
        destination,
        disclosures,
        preview: {
          pngDataUrl: "data:image/png;base64," + png.toString("base64"),
          widthDots: rendered.widthDots,
          heightDots: rendered.heightDots,
        },
      },
      { headers: noStore },
    );
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return Response.json({ destination, disclosures, refusal: error.message }, { headers: noStore });
  }
}
