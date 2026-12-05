import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { validTimeZone } from "@receipty/shared/printer-identity";
import { openAgentThread, signSessionAccessToken } from "@/lib/agent/threads";
import { cachedAiAllowance, cachedEarlierTurnsOfOpenChat } from "@/lib/cached-reads";
import { fullModeEnabled } from "@/lib/environment";
import { timeZoneCookie } from "@/lib/household/shell-preferences";
import { AgentChat } from "./agent-chat";
import { signedInPrinterAddress, type PrinterAddress } from "./printer-address";

// The chat page alone loads the agent's client, so the chat lives apart from the other printer screens.

function readRememberedTimeZone(rawCookieValue: string | undefined): string | undefined {
  if (!rawCookieValue) return undefined;
  try {
    const decoded = decodeURIComponent(rawCookieValue);
    return validTimeZone(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
}

/** The person's private chat with a printer's built-in agent. Full mode only. */
export async function AgentChatScreen({ address }: { address: PrinterAddress }) {
  const { id, session } = await signedInPrinterAddress(address);
  if (!fullModeEnabled()) notFound();
  const actor = { userId: session.user.id, name: session.user.name };
  const [thread, allowance, cookieStore] = await Promise.all([
    openAgentThread(actor, id),
    cachedAiAllowance(id),
    cookies(),
  ]);
  if (!thread) notFound();
  const rememberedTimeZone = readRememberedTimeZone(cookieStore.get(timeZoneCookie)?.value);
  const [earlierTurns, initialToken] = await Promise.all([
    cachedEarlierTurnsOfOpenChat(actor, id, thread.eveSessionId),
    signSessionAccessToken(actor, thread.printer, thread.eveSessionId, rememberedTimeZone),
  ]);
  return (
    <AgentChat
      printerId={id}
      printer={{ name: thread.printer.name, icon: thread.printer.icon, color: thread.printer.color }}
      person={{ name: session.user.name, photoMediaId: session.user.image ?? null }}
      eveSessionId={thread.eveSessionId}
      initialAccessToken={{ token: initialToken, timeZone: rememberedTimeZone ?? null }}
      earlierTurns={earlierTurns}
      allowance={{
        allowanceUsd: allowance.allowanceUsd,
        spentUsd: allowance.spentUsd,
        renewsAt: allowance.renewsAt.toISOString(),
        exhausted: allowance.exhausted,
      }}
    />
  );
}
