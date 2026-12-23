import { z } from "zod";
import { fullModeEnabled } from "@/lib/environment";
import { readGroup } from "@/lib/household/groups";
import {
  composeGroupPrintDocument,
  extractDocumentDisclosures,
  resolveAudience,
} from "@/lib/household/messages";
import { replyElements } from "@/lib/household/replies";
import { householdSession } from "@/lib/household/session";
import { noStore } from "@/lib/http";
import {
  assertPrintableMediaOwnedBy,
  encodePng,
  PrintDocumentRenderError,
  renderPrintDocument,
} from "@/lib/print/render";
import { isUuid } from "@/lib/uuid";
import { messageAudienceSchema, replyWindowHoursChoiceSchema } from "@receipty/shared/message-audience";
import { defaultReplyWindowHours } from "@receipty/shared/message-limits";
import { printDocumentSchema } from "@receipty/shared/print-document";
import { validTimeZone } from "@receipty/shared/printer-identity";

const previewDraftRequestSchema = z.object({
  audience: messageAudienceSchema,
  document: printDocumentSchema,
  replyWindowHours: replyWindowHoursChoiceSchema.default(defaultReplyWindowHours),
  timeZone: z.string().min(1).max(100).optional(),
});

// Deterministic placeholders of the exact length of a real UUID and randomSecret() so the preview QR
// has the same module count and paper height as the real printed slip without minting a secret.
const previewReplyMessageId = "00000000-0000-4000-8000-000000000000";
const previewReplySecret = "0".repeat(43);

/**
 * Resolves where an Eve group-receipt draft will go, renders its exact thermal preview PNG (with
 * server-prepended attribution and optional reply QR), and extracts hidden text / QR URL disclosures.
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

  const { audience, document, replyWindowHours, timeZone } = parsed.data;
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

  const senderPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === session.user.id));
  const previewTimeZone =
    (timeZone && validTimeZone(timeZone) ? timeZone : null) ??
    destinations[0]?.timeZone ??
    senderPrinter?.timeZone ??
    "UTC";
  const closing =
    replyWindowHours > 0
      ? replyElements(
          previewReplyMessageId,
          previewReplySecret,
          new Date(Date.now() + replyWindowHours * 3_600_000),
          previewTimeZone,
        )
      : [];

  const composed = composeGroupPrintDocument({
    senderName: session.user.name,
    audienceLabel,
    forOnePerson: Boolean(addressedTo),
    body: document,
    closing,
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
