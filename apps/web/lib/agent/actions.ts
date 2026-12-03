"use server";
import { redirect } from "next/navigation";
import { messageAudienceSchema } from "@/lib/household/message-audience";
import { describeMessageAudience } from "@/lib/household/messages";
import { validTimeZone } from "@/lib/household/printer-identity";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { printDocumentSchema, type PrintDocument } from "@/lib/print/document";
import { encodePng, PrintDocumentRenderError, renderPrintDocument } from "@/lib/print/render";
import { submitPrintJobAsMember } from "@/lib/print/submit";
import { continueChat, deleteChat, listEarlierChats, type EarlierChat } from "./chats";
import { restartAgentThread, signThreadAccessToken } from "./threads";

async function signedInMember(printerId: unknown) {
  if (!isUuid(printerId)) return null;
  const session = await householdSession();
  return session ? { userId: session.user.id, name: session.user.name, printerId } : null;
}

/**
 * A fresh token for the signed-in person's chat with this printer. The browser sends it to the agent
 * service. It carries the browser's time zone, so the agent knows the person's day and when to run
 * the slips they schedule.
 */
export async function agentAccessTokenAction(printerId: string, timeZone: string): Promise<string | null> {
  if (!validTimeZone(timeZone)) throw new Error(`The browser's time zone "${timeZone}" is not one this app knows.`);
  const member = await signedInMember(printerId);
  return member && signThreadAccessToken(member, member.printerId, timeZone);
}

/** Starts a new empty chat after eve ended the old one. Returns the new session ID. */
export async function restartAgentThreadAction(printerId: string): Promise<string | null> {
  const member = await signedInMember(printerId);
  const thread = member && (await restartAgentThread(member, member.printerId));
  return thread ? thread.eveSessionId : null;
}

/** The person's earlier chats with this printer, for the Chats list. Null when they are signed out or not at it. */
export async function listEarlierChatsAction(printerId: string): Promise<EarlierChat[] | null> {
  const member = await signedInMember(printerId);
  return member && listEarlierChats(member, member.printerId);
}

/** Deletes one of the person's chats. */
export async function deleteChatAction(printerId: string, chatId: string): Promise<{ outcome: "deleted" } | { outcome: "refused"; reason: string }> {
  const member = await signedInMember(printerId);
  if (!member || !isUuid(chatId) || !(await deleteChat(member, member.printerId, chatId)))
    return { outcome: "refused", reason: "This chat is already gone." };
  return { outcome: "deleted" };
}

/** Makes an earlier chat the open one, then opens it. Returns only when it cannot. */
export async function continueChatAction(printerId: string, chatId: string): Promise<{ outcome: "refused"; reason: string }> {
  const member = await signedInMember(printerId);
  if (!member || !isUuid(chatId) || !(await continueChat(member, member.printerId, chatId)))
    return { outcome: "refused", reason: "This chat is no longer kept." };
  redirect("/printers/" + member.printerId);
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
  if (!member || !isUuid(groupId) || !parsedAudience.success) return null;
  return describeMessageAudience(member, groupId, parsedAudience.data);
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
  if (!member || typeof words !== "string" || !isUuid(requestId))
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
