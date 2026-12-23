import { defineTool } from "eve/tools";
import { z } from "zod";
import { messageAudienceSchema, replyWindowHoursChoiceSchema } from "@receipty/shared/message-audience";
import { defaultReplyWindowHours } from "@receipty/shared/message-limits";
import { printDocumentSchema } from "@receipty/shared/print-document";
import { actingMember, printServiceJson, toolIdempotencyKey } from "../lib/receipty";

export default defineTool({
  description:
    "Sends a designed receipt from this person to a group they are in: to every printer in it, to some of its printers, or to one person in it. Each destination printer prints it, and the group's feed shows it. The app automatically prepends who sent it and who it is for, and appends a paper reply QR when replyWindowHours > 0 (1 hour by default). For an image from /workspace, call save_slip_image first to get its mediaId. The app shows the exact rendered preview, destination, and any hidden text or QR links, and nothing is sent until the person approves.",
  inputSchema: z.object({
    groupId: z.uuid().describe("From list_my_groups."),
    document: printDocumentSchema.describe(
      "The receipt body using the full design palette. Do not repeat a From/To header; the app prepends it automatically. Images must reference a stored mediaId (call save_slip_image first for /workspace files).",
    ),
    audience: messageAudienceSchema.describe(
      "everyone: every printer in the group. printers: the printers named. person: every printer that person is at.",
    ),
    replyWindowHours: replyWindowHoursChoiceSchema
      .default(defaultReplyWindowHours)
      .describe("Hours recipients have to reply from paper: 1 (default), 4, 12, 24, or 0 for no replies."),
  }),
  label: { start: () => "Draft a receipt for a group" },
  // A slip for other people always waits for this person's own decision, so a scheduled run,
  // which nobody watches, may not send one.
  approval: ({ session }) =>
    session.schedule
      ? { type: "denied", reason: "A scheduled task cannot send to other people, because nobody is there to approve it." }
      : "user-approval",
  async execute(input, ctx) {
    const rawTimeZone =
      ctx.session.auth.current?.attributes.timeZone ?? ctx.session.auth.initiator?.attributes.timeZone;
    const senderTimeZone = typeof rawTimeZone === "string" ? rawTimeZone : undefined;
    return printServiceJson<{ groupId: string; sent: true; messageId: string }>(
      "group-messages",
      {
        ...actingMember(ctx.session),
        groupId: input.groupId,
        document: input.document,
        audience: input.audience,
        replyWindowHours: input.replyWindowHours,
        ...(senderTimeZone ? { senderTimeZone } : {}),
        idempotencyKey: toolIdempotencyKey(ctx),
      },
      ctx.abortSignal,
    );
  },
});
