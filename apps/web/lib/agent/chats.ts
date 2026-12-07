import { after } from "next/server";
import { and, asc, desc, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import { agentChat, agentChatTurn, agentThread, printJob } from "@/db/schema";
import { database } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import type { PrintDocument } from "@receipty/shared/print-document";
import { chatTitleSourceFromTurnText } from "./attachment-blocks";
import { endEveSession, findThread, startContinuedEveSession, type ChatHistoryEntry } from "./threads";

// A person's chats with a printer's agent, kept so they can read one again or continue it.
// agent/hooks/save-chat-turns.ts saves each finished turn. A chat is private to its person, and is
// deleted 90 days after it was last used.

const keptFor = sql`interval '90 days'`;
/** How many of a chat's most recent turns a continued chat brings into its new session. */
const continuedTurnLimit = 40;
const maximumTitleCharacters = 80;

export type SavedChatTurn = {
  id: string;
  personText: string;
  replyMarkdown: string;
  slips: { printJobId: string; document: PrintDocument }[];
};

export type EarlierChat = { id: string; title: string; lastActiveAt: Date };

/** The chat's first words, on one line. */
function titleOf(personText: string): string {
  const line = chatTitleSourceFromTurnText(personText).replace(/\s+/g, " ").trim();
  return line.length > maximumTitleCharacters ? line.slice(0, maximumTitleCharacters - 1).trimEnd() + "…" : line;
}

/** The person's own chat with the printer, while it is still kept. */
function ownChat(actor: { userId: string }, printerId: string, chatId: string) {
  return and(
    eq(agentChat.id, chatId),
    eq(agentChat.userId, actor.userId),
    eq(agentChat.ownershipPeriodId, printerId),
    gt(agentChat.lastActiveAt, sql`now() - ${keptFor}`),
  );
}

/**
 * Saves one finished turn, and starts the chat on its first. A turn saved twice is kept once.
 * Old chats for this person are pruned after the response. False when the person has left the printer.
 */
export async function saveChatTurn(turn: {
  userId: string;
  ownershipPeriodId: string;
  eveSessionId: string;
  eveTurnId: string;
  title?: string;
  personText: string;
  replyMarkdown: string;
  printJobIds: string[];
}): Promise<boolean> {
  const [printer] = await memberPrinters(turn.userId, turn.ownershipPeriodId);
  if (!printer) return false;
  await database().transaction(async (tx) => {
    const [chat] = await tx
      .insert(agentChat)
      .values({
        userId: turn.userId,
        ownershipPeriodId: turn.ownershipPeriodId,
        eveSessionId: turn.eveSessionId,
        title: titleOf(turn.title ?? turn.personText),
      })
      .onConflictDoUpdate({ target: agentChat.eveSessionId, set: { lastActiveAt: sql`now()` } })
      .returning({ id: agentChat.id, userId: agentChat.userId, ownershipPeriodId: agentChat.ownershipPeriodId });
    if (chat.userId !== turn.userId || chat.ownershipPeriodId !== turn.ownershipPeriodId)
      throw new Error(`eve session ${turn.eveSessionId} belongs to a chat with another person or printer.`);
    await tx
      .insert(agentChatTurn)
      .values({
        chatId: chat.id,
        eveSessionId: turn.eveSessionId,
        eveTurnId: turn.eveTurnId,
        personText: turn.personText,
        replyMarkdown: turn.replyMarkdown,
        printJobIds: turn.printJobIds,
      })
      .onConflictDoNothing({ target: [agentChatTurn.eveSessionId, agentChatTurn.eveTurnId] });
  });
  after(async () => {
    await database()
      .delete(agentChat)
      .where(and(eq(agentChat.userId, turn.userId), lt(agentChat.lastActiveAt, sql`now() - ${keptFor}`)));
  });
  return true;
}

/** A chat's turns in order, with the slips Eve printed in each. Leaves out turns of one session when named. */
async function savedTurns(chatId: string, printerId: string, exceptEveSessionId?: string): Promise<SavedChatTurn[]> {
  const turns = await database()
    .select({
      id: agentChatTurn.id,
      personText: agentChatTurn.personText,
      replyMarkdown: agentChatTurn.replyMarkdown,
      printJobIds: agentChatTurn.printJobIds,
    })
    .from(agentChatTurn)
    .where(
      and(
        eq(agentChatTurn.chatId, chatId),
        exceptEveSessionId ? ne(agentChatTurn.eveSessionId, exceptEveSessionId) : undefined,
      ),
    )
    .orderBy(asc(agentChatTurn.settledAt), asc(agentChatTurn.id));
  const printJobIds = turns.flatMap((turn) => turn.printJobIds);
  const jobs = printJobIds.length
    ? await database()
        .select({ id: printJob.id, document: printJob.document })
        .from(printJob)
        .where(and(inArray(printJob.id, printJobIds), eq(printJob.ownershipPeriodId, printerId)))
    : [];
  const documents = new Map(jobs.map((job) => [job.id, job.document]));
  return turns.map(({ printJobIds, ...turn }) => ({
    ...turn,
    slips: printJobIds.flatMap((printJobId) => {
      const document = documents.get(printJobId);
      return document ? [{ printJobId, document }] : [];
    }),
  }));
}

/** The person's earlier chats with a printer, newest first, without the one open now. Null when they are not at it. */
export async function listEarlierChats(actor: { userId: string }, printerId: string): Promise<EarlierChat[] | null> {
  const [printer] = await memberPrinters(actor.userId, printerId);
  if (!printer) return null;
  const [thread] = await findThread(actor.userId, printerId);
  return database()
    .select({ id: agentChat.id, title: agentChat.title, lastActiveAt: agentChat.lastActiveAt })
    .from(agentChat)
    .where(
      and(
        eq(agentChat.userId, actor.userId),
        eq(agentChat.ownershipPeriodId, printerId),
        gt(agentChat.lastActiveAt, sql`now() - ${keptFor}`),
        thread ? ne(agentChat.eveSessionId, thread.eveSessionId) : undefined,
      ),
    )
    .orderBy(desc(agentChat.lastActiveAt));
}

/** One of the person's chats with a printer, to read. Null when it is not theirs or no longer kept. */
export async function readChat(actor: { userId: string }, printerId: string, chatId: string) {
  const [printer] = await memberPrinters(actor.userId, printerId);
  if (!printer) return null;
  const [chat] = await database()
    .select({ title: agentChat.title, lastActiveAt: agentChat.lastActiveAt })
    .from(agentChat)
    .where(ownChat(actor, printerId, chatId));
  if (!chat) return null;
  return { printer, title: chat.title, lastActiveAt: chat.lastActiveAt, turns: await savedTurns(chatId, printerId) };
}

/**
 * The turns of the open chat that came before its session, when the person continued an earlier
 * chat. eve shows the session's own turns.
 */
export async function earlierTurnsOfOpenChat(actor: { userId: string }, printerId: string, eveSessionId: string) {
  const [chat] = await database()
    .select({ id: agentChat.id })
    .from(agentChat)
    .where(
      and(
        eq(agentChat.eveSessionId, eveSessionId),
        eq(agentChat.userId, actor.userId),
        eq(agentChat.ownershipPeriodId, printerId),
        gt(agentChat.lastActiveAt, sql`now() - ${keptFor}`),
      ),
    );
  return chat ? savedTurns(chat.id, printerId, eveSessionId) : [];
}

/** Deletes one of the person's earlier chats (never the active open thread). False when not found or active. */
export async function deleteChat(actor: { userId: string }, printerId: string, chatId: string): Promise<boolean> {
  const [printer] = await memberPrinters(actor.userId, printerId);
  if (!printer) return false;
  const [thread] = await findThread(actor.userId, printerId);
  const deleted = await database()
    .delete(agentChat)
    .where(
      and(
        ownChat(actor, printerId, chatId),
        thread ? ne(agentChat.eveSessionId, thread.eveSessionId) : undefined,
      ),
    )
    .returning({ id: agentChat.id });
  return deleted.length > 0;
}

/**
 * Makes an earlier chat the open one. Starts the replacement session before ending the prior one
 * so a failure never leaves the open thread pointing at an ended session.
 */
export async function continueChat(actor: { userId: string; name: string }, printerId: string, chatId: string): Promise<boolean> {
  const [printer] = await memberPrinters(actor.userId, printerId);
  if (!printer) return false;
  const [chat] = await database()
    .select({ eveSessionId: agentChat.eveSessionId })
    .from(agentChat)
    .where(ownChat(actor, printerId, chatId));
  if (!chat) return false;
  const [thread] = await findThread(actor.userId, printerId);
  if (thread?.eveSessionId === chat.eveSessionId) return true;
  // Eve sees each slip it printed as the print call it made, so it knows the slip went out.
  const history: ChatHistoryEntry[] = (await savedTurns(chatId, printerId)).slice(-continuedTurnLimit).flatMap((turn) => {
    const replyParts = [
      ...turn.slips.map((slip) => ({
        type: "tool" as const,
        name: "print_on_my_printer" as const,
        input: { document: slip.document },
        output: { id: slip.printJobId },
      })),
      ...(turn.replyMarkdown ? [{ type: "text" as const, text: turn.replyMarkdown }] : []),
    ];
    if (!turn.personText) return [];
    return [
      { id: turn.id + ":person", role: "user" as const, text: turn.personText },
      ...(replyParts.length ? [{ id: turn.id + ":reply", role: "assistant" as const, parts: replyParts }] : []),
    ];
  });
  if (!history.length) return false;
  const eveSessionId = await startContinuedEveSession(actor, printer, history);
  try {
    await database().transaction(async (tx) => {
      await tx
        .insert(agentThread)
        .values({ userId: actor.userId, ownershipPeriodId: printerId, eveSessionId })
        .onConflictDoUpdate({ target: [agentThread.userId, agentThread.ownershipPeriodId], set: { eveSessionId } });
      await tx.update(agentChat).set({ eveSessionId, lastActiveAt: sql`now()` }).where(eq(agentChat.id, chatId));
    });
  } catch (error) {
    await endEveSession(actor, printer, eveSessionId).catch((cleanupError: unknown) => {
      console.error("Failed to clean up Eve session after chat-continue DB rollback", { eveSessionId, error: cleanupError });
    });
    throw error;
  }
  if (thread) {
    await endEveSession(actor, printer, thread.eveSessionId).catch((cleanupError: unknown) => {
      console.error("Failed to end replaced Eve session after continuing chat", {
        eveSessionId: thread.eveSessionId,
        error: cleanupError,
      });
    });
  }
  return true;
}
