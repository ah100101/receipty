"use server";
import { prototypeEnabled } from "@/lib/environment";
import { messageAudienceSchema } from "@/lib/household/message-limits";
import { describeMessageAudience } from "@/lib/household/messages";
import { householdSession } from "@/lib/household/session";
import { printDocumentSchema, type PrintDocument } from "@/lib/print/document";
import { readPrintJobAsMember, type PrintJobState } from "@/lib/print/jobs";
import { encodePng, PrintDocumentRenderError, renderPrintDocument } from "@/lib/print/render";
import { submitPrintJobAsMember } from "@/lib/print/submit";
import { restartAgentThread, signThreadAccessToken } from "./threads";

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function signedInMember(printerId: unknown) {
  if (prototypeEnabled() || typeof printerId !== "string" || !uuidPattern.test(printerId)) return null;
  const session = await householdSession();
  return session ? { userId: session.user.id, name: session.user.name, printerId } : null;
}

/** A fresh token for the signed-in person's chat with this printer. The browser sends it to the agent service. */
export async function agentAccessTokenAction(printerId: string): Promise<string | null> {
  const member = await signedInMember(printerId);
  return member && signThreadAccessToken(member, member.printerId);
}

/** Starts a new empty chat after eve ended the old one. Returns the new session ID. */
export async function restartAgentThreadAction(printerId: string): Promise<string | null> {
  const member = await signedInMember(printerId);
  const thread = member && (await restartAgentThread(member, member.printerId));
  return thread ? thread.eveSessionId : null;
}

/** The slip a document would print as, for the chat's preview pane. Nothing is stored or printed. */
export async function previewSlipAction(
  printerId: string,
  document: unknown,
): Promise<{ outcome: "rendered"; pngDataUrl: string } | { outcome: "refused"; reason: string }> {
  const member = await signedInMember(printerId);
  const parsed = printDocumentSchema.safeParse(document);
  if (!member || !parsed.success) return { outcome: "refused", reason: "This slip cannot be shown." };
  try {
    const png = await encodePng(await renderPrintDocument(parsed.data));
    return { outcome: "rendered", pngDataUrl: "data:image/png;base64," + png.toString("base64") };
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return { outcome: "refused", reason: error.message };
  }
}

/** Where a draft of Eve's would go, for the card on which the person approves it. Null when it cannot go there. */
export async function describeGroupMessageAction(
  printerId: string,
  groupId: string,
  audience: unknown,
): Promise<{ groupName: string; audienceLabel: string; printerCount: number } | null> {
  const member = await signedInMember(printerId);
  const parsedAudience = messageAudienceSchema.safeParse(audience);
  if (!member || typeof groupId !== "string" || !uuidPattern.test(groupId) || !parsedAudience.success) return null;
  return describeMessageAudience(member, groupId, parsedAudience.data);
}

/** Where a slip the agent printed has got to. */
export async function printJobStateAction(printerId: string, printJobId: string): Promise<PrintJobState | null> {
  const member = await signedInMember(printerId);
  if (!member || typeof printJobId !== "string" || !uuidPattern.test(printJobId)) return null;
  return (await readPrintJobAsMember(member, member.printerId, printJobId))?.state ?? null;
}

/**
 * Prints the person's own words as a slip, with no model call. The chat offers this when the
 * printer's AI allowance for the month is used up.
 */
export async function printOwnWordsAction(
  printerId: string,
  words: string,
  requestId: string,
): Promise<{ outcome: "printed"; printJobId: string } | { outcome: "refused"; reason: string }> {
  const member = await signedInMember(printerId);
  if (!member || typeof words !== "string" || typeof requestId !== "string" || !uuidPattern.test(requestId))
    return { outcome: "refused", reason: "This request is not valid." };
  const document = printDocumentSchema.safeParse({
    version: 1,
    theme: "message",
    elements: [{ type: "text", text: words.trim() }],
  } satisfies PrintDocument);
  if (!document.success) return { outcome: "refused", reason: "Write up to 2,000 characters to print." };
  try {
    const result = await submitPrintJobAsMember(member, member.printerId, {
      document: document.data,
      idempotencyKey: requestId,
    });
    if (!result) return { outcome: "refused", reason: "You no longer have access to this printer." };
    if (result.outcome === "idempotency_key_reused")
      return { outcome: "refused", reason: "This slip was already sent. Write a new one." };
    return { outcome: "printed", printJobId: result.printJob.id };
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return { outcome: "refused", reason: error.message };
  }
}
