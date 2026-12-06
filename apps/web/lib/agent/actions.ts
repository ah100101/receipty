"use server";
import { redirect } from "next/navigation";
import { fullModeEnabled } from "@/lib/environment";
import { memberPrinters } from "@/lib/household/membership";
import { listNotes } from "@/lib/household/notes";
import { validTimeZone } from "@receipty/shared/printer-identity";
import { fullModeMember, householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { readAllTodoLists } from "@/lib/household/todos";
import { printDocumentLimits, printDocumentSchema, type PrintDocument } from "@receipty/shared/print-document";
import { PrintDocumentRenderError } from "@/lib/print/render";
import { submitPrintJobAsMember } from "@/lib/print/submit";
import { continueChat, deleteChat, listEarlierChats, type EarlierChat } from "./chats";
import { restartAgentThread, signThreadAccessToken } from "./threads";

async function signedInFullModeMember(printerId: unknown) {
  if (!fullModeEnabled() || !isUuid(printerId)) return null;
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
  const member = await signedInFullModeMember(printerId);
  return member && signThreadAccessToken(member, member.printerId, timeZone);
}

/** Starts a new empty chat after eve ended the old one. Returns the new session ID. */
export async function restartAgentThreadAction(printerId: string): Promise<string | null> {
  const member = await signedInFullModeMember(printerId);
  const thread = member && (await restartAgentThread(member, member.printerId));
  return thread ? thread.eveSessionId : null;
}

/** The person's earlier chats with this printer, for the Chats list. Null when they are signed out or not at it. */
export async function listEarlierChatsAction(printerId: string): Promise<EarlierChat[] | null> {
  const member = await signedInFullModeMember(printerId);
  return member && listEarlierChats(member, member.printerId);
}

/** Deletes one of the person's chats. */
export async function deleteChatAction(printerId: string, chatId: string): Promise<{ outcome: "deleted" } | { outcome: "refused"; reason: string }> {
  const member = await signedInFullModeMember(printerId);
  if (!member || !isUuid(chatId) || !(await deleteChat(member, member.printerId, chatId)))
    return { outcome: "refused", reason: "This chat is already gone." };
  return { outcome: "deleted" };
}

/** Makes an earlier chat the open one, then opens it. Returns only when it cannot. */
export async function continueChatAction(printerId: string, chatId: string): Promise<{ outcome: "refused"; reason: string }> {
  const member = await signedInFullModeMember(printerId);
  if (!member || !isUuid(chatId) || !(await continueChat(member, member.printerId, chatId)))
    return { outcome: "refused", reason: "This chat is no longer kept." };
  redirect("/printers/" + member.printerId);
}

export type AgentAttachmentPickerData = {
  notes: { id: string; title: string; body: string; scopeLabel: string }[];
  todoLists: {
    id: string;
    name: string;
    scopeLabel: string;
    tasks: { text: string; tag: string; completed: boolean }[];
  }[];
};

export async function listAgentAttachmentsAction(): Promise<AgentAttachmentPickerData | null> {
  const member = await fullModeMember();
  if (!member) return null;
  const [notes, lists] = await Promise.all([listNotes(member), readAllTodoLists(member)]);
  return {
    notes: notes.map((entry) => ({
      id: entry.id,
      title: entry.title,
      body: entry.body,
      scopeLabel: entry.printer ? `Shared · ${entry.printer.name}` : "Personal",
    })),
    todoLists: lists.map((list) => ({
      id: list.id,
      name: list.name,
      scopeLabel: list.printer ? `Shared · ${list.printer.name}` : "Personal",
      tasks: list.tasks.map(({ text, tag, completed }) => ({ text, tag, completed })),
    })),
  };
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
  const member = await signedInFullModeMember(printerId);
  if (!member || typeof words !== "string" || !isUuid(requestId))
    return { outcome: "refused", reason: "This request is not valid." };
  const [printer] = await memberPrinters(member.userId, member.printerId);
  if (!printer) return { outcome: "refused", reason: "You no longer have access to this printer." };
  const document = printDocumentSchema.safeParse({
    version: 1,
    theme: "message",
    elements: [{ type: "text", text: words.trim() }],
  } satisfies PrintDocument);
  if (!document.success)
    return {
      outcome: "refused",
      reason: `Write up to ${printDocumentLimits.maximumCharactersPerText.toLocaleString("en-US")} characters to print.`,
    };
  try {
    const result = await submitPrintJobAsMember(member, member.printerId, {
      document: document.data,
      idempotencyKey: requestId,
    });
    if (!result) return { outcome: "refused", reason: "You no longer have access to this printer." };
    if (result.outcome === "idempotency_key_reused")
      return { outcome: "refused", reason: "This receipt was already sent. Write a new one." };
    return { outcome: "printed", printJobId: result.printJob.id };
  } catch (error) {
    if (!(error instanceof PrintDocumentRenderError)) throw error;
    return { outcome: "refused", reason: error.message };
  }
}
