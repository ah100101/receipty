import { notFound } from "next/navigation";
import { openAgentThread } from "@/lib/agent/threads";
import { readAiAllowance } from "@/lib/agent/usage";
import { fullModeEnabled } from "@/lib/environment";
import { AgentChat } from "./agent-chat";
import { signedInPrinterAddress, type PrinterAddress } from "./printer-address";

// The chat page alone loads the agent's client, so the chat lives apart from the other printer screens.

/** The person's private chat with a printer's built-in agent. Full mode only. */
export async function AgentChatScreen({ address }: { address: PrinterAddress }) {
  const { id, session } = await signedInPrinterAddress(address);
  if (!fullModeEnabled()) notFound();
  const [thread, allowance] = await Promise.all([
    openAgentThread({ userId: session.user.id, name: session.user.name }, id),
    readAiAllowance(id),
  ]);
  if (!thread) notFound();
  return (
    <AgentChat
      printerId={id}
      printer={thread.printer}
      eveSessionId={thread.eveSessionId}
      allowance={{
        allowanceUsd: allowance.allowanceUsd,
        spentUsd: allowance.spentUsd,
        renewsAt: allowance.renewsAt.toISOString(),
        exhausted: allowance.exhausted,
      }}
    />
  );
}
