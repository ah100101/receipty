import { defineTool } from "eve/tools";
import { z } from "zod";
import { messageAudienceSchema } from "../../apps/web/lib/household/message-audience";
import { maximumMessageCharacters } from "../../apps/web/lib/household/message-limits";
import { actingMember, callPrintService, printServiceError } from "../lib/receipty";

export default defineTool({
  description:
    "Sends a slip from this person to a group they are in: to every printer in it, to some of its printers, or to one person in it. Each destination printer prints it, and the group's feed shows it. The app shows the person the exact words and where they go, and nothing is sent until they approve. Write it as the person would, in their voice.",
  inputSchema: z.object({
    groupId: z.uuid().describe("From list_my_groups."),
    text: z.string().min(1).max(maximumMessageCharacters).describe("The words on the slip. Plain text."),
    audience: messageAudienceSchema.describe("everyone: every printer in the group. printers: the printers named. person: every printer that person is at."),
  }),
  label: { start: () => "Draft a slip for a group" },
  // A slip for other people always waits for this person's own decision, so a scheduled run,
  // which nobody watches, may not send one.
  approval: ({ session }) =>
    session.schedule
      ? { type: "denied", reason: "A scheduled slip cannot send to other people, because nobody is there to approve it." }
      : "user-approval",
  async execute(input, ctx) {
    // The call ID makes the message's ID, so a step that runs twice still sends one message.
    const response = await callPrintService(
      "group-messages",
      { ...actingMember(ctx.session), ...input, idempotencyKey: ctx.callId },
      ctx.abortSignal,
    );
    if (!response.ok) throw await printServiceError(response);
    return (await response.json()) as { groupId: string; sent: true };
  },
});
