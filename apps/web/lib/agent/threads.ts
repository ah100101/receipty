import { Client } from "eve/client";
import { and, eq } from "drizzle-orm";
import { agentThread } from "@/db/schema";
import { database } from "@/lib/database";
import { memberPrinters } from "@/lib/household/membership";
import { signAgentAccessToken } from "./credentials";

// A person has one private chat with each of their printers. eve keeps the conversation, and
// agent_thread records which eve session it is. Only this app starts sessions, so the row exists
// before a browser ever reaches one, and the agent holds every browser to the session in its token.

export type AgentThread = { eveSessionId: string; printer: { name: string; icon: string; color: string } };

function findThread(userId: string, ownershipPeriodId: string) {
  return database()
    .select({ eveSessionId: agentThread.eveSessionId })
    .from(agentThread)
    .where(and(eq(agentThread.userId, userId), eq(agentThread.ownershipPeriodId, ownershipPeriodId)));
}

/** Asks the agent service for a new, empty session that belongs to this person and printer. */
async function startEveSession(actor: { userId: string; name: string }, printer: { id: string; name: string; voice: string }) {
  const agentServiceUrl = process.env.EVE_INTERNAL_URL;
  if (!agentServiceUrl) throw new Error("EVE_INTERNAL_URL is missing. vercel.ts binds the web service to the eve service; run the app with vercel dev or deploy it on Vercel.");
  const agent = new Client({
    baseUrl: agentServiceUrl,
    auth: {
      bearer: await signAgentAccessToken({
        userId: actor.userId,
        personName: actor.name,
        ownershipPeriodId: printer.id,
        printerName: printer.name,
        printerVoice: printer.voice,
        mayStartSession: true,
      }),
    },
  });
  const { session } = await agent.sessions.create();
  return session.id;
}

/** The person's chat with one of their printers, started on first use. Null when they are not a member of it. */
export async function openAgentThread(
  actor: { userId: string; name: string },
  ownershipPeriodId: string,
): Promise<AgentThread | null> {
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return null;
  const [existing] = await findThread(actor.userId, ownershipPeriodId);
  if (existing) return { eveSessionId: existing.eveSessionId, printer };
  const eveSessionId = await startEveSession(actor, printer);
  await database()
    .insert(agentThread)
    .values({ userId: actor.userId, ownershipPeriodId, eveSessionId })
    .onConflictDoNothing({ target: [agentThread.userId, agentThread.ownershipPeriodId] });
  // Two tabs can open the chat at once. Both use the row that was saved first.
  const [saved] = await findThread(actor.userId, ownershipPeriodId);
  if (!saved) throw new Error("An agent thread was saved and then could not be read");
  return { eveSessionId: saved.eveSessionId, printer };
}

/**
 * Replaces a chat whose eve session has ended, which eve does after 30 idle days, with a new empty one.
 * Null when the person is not a member of the printer.
 */
export async function restartAgentThread(
  actor: { userId: string; name: string },
  ownershipPeriodId: string,
): Promise<AgentThread | null> {
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  if (!printer) return null;
  const eveSessionId = await startEveSession(actor, printer);
  await database()
    .insert(agentThread)
    .values({ userId: actor.userId, ownershipPeriodId, eveSessionId })
    .onConflictDoUpdate({ target: [agentThread.userId, agentThread.ownershipPeriodId], set: { eveSessionId } });
  return { eveSessionId, printer };
}

/** A short-lived token that lets the person's browser reach their own chat, and nothing else, on the agent service. */
export async function signThreadAccessToken(
  actor: { userId: string; name: string },
  ownershipPeriodId: string,
): Promise<string | null> {
  const [printer] = await memberPrinters(actor.userId, ownershipPeriodId);
  const [thread] = printer ? await findThread(actor.userId, ownershipPeriodId) : [];
  if (!printer || !thread) return null;
  return signAgentAccessToken({
    userId: actor.userId,
    personName: actor.name,
    ownershipPeriodId,
    printerName: printer.name,
    printerVoice: printer.voice,
    eveSessionId: thread.eveSessionId,
  });
}
