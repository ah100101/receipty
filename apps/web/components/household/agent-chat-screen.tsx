import { cacheLife, navigation } from "next/cache";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { validTimeZone } from "@receipty/shared/printer-identity";
import { openAgentThread, signSessionAccessToken } from "@/lib/agent/threads";
import { cachedAiAllowance, cachedEarlierTurnsOfOpenChat, cachedMemberPrinter } from "@/lib/cached-reads";
import { fullModeEnabled } from "@/lib/environment";
import { timeZoneCookie } from "@/lib/household/shell-preferences";
import { AgentChat, AgentChatHeaderFrame } from "./agent-chat";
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

/**
 * Private-cached header shell for a printer's chat. Held in the browser Router Cache (and included
 * in `<Link prefetch={true}>` runtime prefetches) so returning to the chat shows the real printer
 * tile, name and monthly allowance immediately with zero header skeleton flash.
 */
export async function AgentChatShell({ address, children }: { address: PrinterAddress; children: ReactNode }) {
  "use cache: private";
  cacheLife({ stale: 60 });
  const { id, session } = await signedInPrinterAddress(address);
  if (!fullModeEnabled()) notFound();
  const [printer, allowance] = await Promise.all([
    cachedMemberPrinter(session.user.id, id),
    cachedAiAllowance(id),
  ]);
  if (!printer) notFound();
  return (
    <AgentChatHeaderFrame
      printerId={id}
      printer={{ name: printer.name, icon: printer.icon, color: printer.color }}
      allowance={{
        allowanceUsd: allowance.allowanceUsd,
        spentUsd: allowance.spentUsd,
        renewsAt: allowance.renewsAt.toISOString(),
        exhausted: allowance.exhausted,
      }}
    >
      {children}
    </AgentChatHeaderFrame>
  );
}

/** The person's live private chat body with a printer's built-in agent. Full mode only. */
export async function AgentChatBody({ address }: { address: PrinterAddress }) {
  // Defer thread creation, session lookup and token minting until an actual navigation so
  // `<Link prefetch={true}>` only prefetches the read-only header shell with zero side effects.
  await navigation();
  const { id, session } = await signedInPrinterAddress(address);
  if (!fullModeEnabled()) notFound();
  const actor = { userId: session.user.id, name: session.user.name };
  const [thread, allowance, cookieStore] = await Promise.all([
    openAgentThread(actor, id, cachedMemberPrinter),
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
      allowanceExhausted={allowance.exhausted}
    />
  );
}
