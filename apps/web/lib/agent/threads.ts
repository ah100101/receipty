import { Client, SessionNotActiveError } from "eve/client";
import { and, eq } from "drizzle-orm";
import { agentThread } from "@/db/schema";
import { database } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import type { PrintDocument } from "@receipty/shared/print-document";
import { signAgentAccessToken } from "./credentials";

// A person has one chat open with each of their printers. eve keeps the open conversation, and
// agent_thread records which eve session it is. lib/agent/chats.ts keeps every chat for the
// person's chat history. Only this app starts sessions, so the row exists before a browser ever
// reaches one, and the agent holds every browser to the session in its token.

export type AgentThread = {
  eveSessionId: string;
  printer: { id: string; name: string; icon: string; color: string; voice: string };
};

export function findThread(userId: string, ownershipPeriodId: string) {
  return database()
    .select({ eveSessionId: agentThread.eveSessionId })
    .from(agentThread)
    .where(and(eq(agentThread.userId, userId), eq(agentThread.ownershipPeriodId, ownershipPeriodId)));
}

type ThreadPrinter = { id: string; name: string; voice: string };

function agentServiceUrl(): string {
  const url = process.env.EVE_INTERNAL_URL;
  if (!url) throw new Error("EVE_INTERNAL_URL is missing. vercel.ts binds the web service to the eve service; run the app with vercel dev or deploy it on Vercel.");
  return url.replace(/\/$/, "");
}

function memberClaims(actor: { userId: string; name: string }, printer: ThreadPrinter) {
  return {
    userId: actor.userId,
    personName: actor.name,
    ownershipPeriodId: printer.id,
    printerName: printer.name,
    printerVoice: printer.voice,
  };
}

/** Asks the agent service for a new, empty session that belongs to this person and printer. */
async function startEveSession(actor: { userId: string; name: string }, printer: ThreadPrinter) {
  const agent = new Client({
    baseUrl: agentServiceUrl(),
    auth: { bearer: await signAgentAccessToken({ ...memberClaims(actor, printer), mayStartSession: true }) },
  });
  const { session } = await agent.sessions.create();
  return session.id;
}

/** One saved message of an earlier chat, as agent/channels/receipty.ts takes it. */
export type ChatHistoryEntry =
  | { id: string; role: "user"; text: string }
  | {
      id: string;
      role: "assistant";
      parts: (
        | { type: "text"; text: string }
        | { type: "tool"; name: "print_on_my_printer"; input: { document: PrintDocument }; output: { id: string } }
      )[];
    };

/** Asks the agent service for a session that starts with an earlier chat's messages. */
export async function startContinuedEveSession(
  actor: { userId: string; name: string },
  printer: ThreadPrinter,
  history: ChatHistoryEntry[],
): Promise<string> {
  const response = await fetch(agentServiceUrl() + "/eve/v1/receipty/continued-chats", {
    method: "POST",
    headers: {
      authorization: "Bearer " + (await signAgentAccessToken({ ...memberClaims(actor, printer), mayStartSession: true })),
      "content-type": "application/json",
    },
    body: JSON.stringify({ history }),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status !== 201)
    throw new Error(`The agent service would not continue the chat. It answered HTTP ${response.status}: ${await response.text()}`);
  const answer = (await response.json()) as { eveSessionId?: unknown };
  if (typeof answer.eveSessionId !== "string") throw new Error("The agent service continued the chat without naming its session.");
  return answer.eveSessionId;
}

/** Ends a session, which lets eve delete its transcript. A session eve has already ended needs nothing. */
export async function endEveSession(actor: { userId: string; name: string }, printer: ThreadPrinter, eveSessionId: string) {
  const agent = new Client({
    baseUrl: agentServiceUrl(),
    auth: { bearer: await signAgentAccessToken({ ...memberClaims(actor, printer), eveSessionId }) },
  });
  try {
    await agent.sessions.attach(eveSessionId).end();
  } catch (error) {
    if (!SessionNotActiveError.is(error) || error.retryable) throw error;
  }
}

/** The person's chat with one of their printers, started on first use. Null when they are not a member of it. */
export async function openAgentThread(
  actor: { userId: string; name: string },
  ownershipPeriodId: string,
  findPrinter: (userId: string, periodId: string) => Promise<AgentThread["printer"] | undefined> = (userId, periodId) =>
    memberPrinters(userId, periodId).then(([printer]) => printer),
): Promise<AgentThread | null> {
  const [printer, [existing]] = await Promise.all([
    findPrinter(actor.userId, ownershipPeriodId),
    findThread(actor.userId, ownershipPeriodId),
  ]);
  if (!printer) return null;
  if (existing) return { eveSessionId: existing.eveSessionId, printer };
  const eveSessionId = await startEveSession(actor, printer);
  await database()
    .insert(agentThread)
    .values({ userId: actor.userId, ownershipPeriodId, eveSessionId })
    .onConflictDoNothing({ target: [agentThread.userId, agentThread.ownershipPeriodId] });
  // Two tabs can open the chat at once. Both use the row that was saved first, and the loser ends its unused session.
  const [saved] = await findThread(actor.userId, ownershipPeriodId);
  if (!saved) throw new Error("An agent thread was saved and then could not be read");
  if (saved.eveSessionId !== eveSessionId) {
    await endEveSession(actor, printer, eveSessionId).catch((error: unknown) => {
      console.error("Failed to end displaced Eve session", { eveSessionId, error });
    });
  }
  return { eveSessionId: saved.eveSessionId, printer };
}

/**
 * Replaces a chat whose eve session has ended (or on New chat) with a new empty one, ending the
 * prior session if it is still open. Null when the person is not a member of the printer.
 */
export async function restartAgentThread(
  actor: { userId: string; name: string },
  ownershipPeriodId: string,
): Promise<AgentThread | null> {
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return null;
  const [previous] = await findThread(actor.userId, ownershipPeriodId);
  const eveSessionId = await startEveSession(actor, printer);
  await database()
    .insert(agentThread)
    .values({ userId: actor.userId, ownershipPeriodId, eveSessionId })
    .onConflictDoUpdate({ target: [agentThread.userId, agentThread.ownershipPeriodId], set: { eveSessionId } });
  if (previous && previous.eveSessionId !== eveSessionId) {
    await endEveSession(actor, printer, previous.eveSessionId).catch((error: unknown) => {
      console.error("Failed to end previous Eve session during restart", { eveSessionId: previous.eveSessionId, error });
    });
  }
  return { eveSessionId, printer };
}

/** Signs a short-lived browser token for an already-verified member, printer and session. */
export function signSessionAccessToken(
  actor: { userId: string; name: string },
  printer: ThreadPrinter,
  eveSessionId: string,
  timeZone?: string,
): Promise<string> {
  return signAgentAccessToken({ ...memberClaims(actor, printer), eveSessionId, timeZone });
}

/** A short-lived token that lets the person's browser reach their own chat, and nothing else, on the agent service. */
export async function signThreadAccessToken(
  actor: { userId: string; name: string },
  ownershipPeriodId: string,
  timeZone: string,
): Promise<string | null> {
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  const [thread] = printer ? await findThread(actor.userId, ownershipPeriodId) : [];
  if (!printer || !thread) return null;
  return signSessionAccessToken(actor, printer, thread.eveSessionId, timeZone);
}
