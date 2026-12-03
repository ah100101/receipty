import { notFound } from "next/navigation";
import { readChat } from "@/lib/agent/chats";
import { requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { ContinueChat, SavedTurnMessages } from "./chat-history";
import { ClockTime } from "./clock-time";
import type { BackLinkTarget } from "./page-frame";

// An earlier chat with a printer's agent, as it was, with Continue. Only the person who had it sees it.

/**
 * The chat an earlier-chat page shows. The way back leads to the printer's open chat. A page calls
 * this once and hands the promise to its header and its content.
 */
export async function earlierChatPlace(address: Promise<{ printerId: string; chatId: string }>) {
  const { printerId, chatId } = await address;
  const person = await requireFullModePerson();
  const chat = isUuid(printerId) && isUuid(chatId) ? await readChat(person, printerId, chatId) : null;
  if (!chat) notFound();
  const back: BackLinkTarget = { href: `/printers/${printerId}`, parent: chat.printer.name };
  return { printerId, chatId, chat, back };
}

export async function EarlierChatContent({ place }: { place: ReturnType<typeof earlierChatPlace> }) {
  const { printerId, chatId, chat } = await place;
  return (
    <div className="agent-workspace">
      <div className="agent-transcript">
        <div className="agent-viewport" role="region" aria-label="Earlier chat" tabIndex={0}>
          <div className="agent-messages">
            <p className="text-meta earlier-chat-date">
              Last used <ClockTime instant={chat.lastActiveAt} form="feed" />
            </p>
            {chat.turns.map((turn) => (
              <SavedTurnMessages key={turn.id} printerId={printerId} printerName={chat.printer.name} turn={turn} />
            ))}
          </div>
        </div>
      </div>
      <div className="agent-composer">
        <ContinueChat printerId={printerId} chatId={chatId} />
      </div>
    </div>
  );
}
