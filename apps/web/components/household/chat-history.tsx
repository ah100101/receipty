"use client";
import { useState } from "react";
import Link from "next/link";
import { Streamdown } from "streamdown";
import { History, Printer as PrinterIcon } from "lucide-react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Message, MessageContent } from "@/components/ui/message";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { continueChatAction, deleteChatAction, listEarlierChatsAction } from "@/lib/agent/actions";
import type { EarlierChat, SavedChatTurn } from "@/lib/agent/chats";
import { PrintJobStatus, SlipPreview } from "./chat-slips";
import { ClockTime } from "./clock-time";
import { Confirm } from "./common";
import { Avatar, PrinterTile } from "./identity";
import { TextPlaceholder } from "./placeholders";
import { useOperation } from "./use-operation";

// The person's earlier chats with a printer: the Chats list beside New chat, and an earlier chat as
// it was. lib/agent/chats.ts keeps them for 90 days after they were last used.

/** One saved turn: the person's words, then the slips Eve printed and its reply. */
export function SavedTurnMessages({
  printerId,
  printer,
  person,
  turn,
}: {
  printerId: string;
  printer: { name: string; icon: string; color: string };
  person: { name: string; photoMediaId: string | null };
  turn: SavedChatTurn;
}) {
  return (
    <>
      <Message align="end">
        <Avatar name={person.name} color={printer.color} photoMediaId={person.photoMediaId} />
        <MessageContent>
          <span className="sr-only">You</span>
          <Bubble align="end" variant="muted">
            <BubbleContent>{turn.personText}</BubbleContent>
          </Bubble>
        </MessageContent>
      </Message>
      {(turn.slips.length > 0 || turn.replyMarkdown) && (
        <Message align="start">
          <PrinterTile printer={printer} size={28} />
          <MessageContent>
            <span className="sr-only">{printer.name}</span>
            {turn.slips.map((slip) => (
              // Folded, as the open chat shows a slip.
              <Trace key={slip.printJobId} className="print-tool">
                <TraceCollapsible>
                  <TraceCollapsibleTrigger>
                    <TraceLine>
                      <TraceIcon>
                        <PrinterIcon />
                      </TraceIcon>
                      <TraceTitle>Print a slip</TraceTitle>
                    </TraceLine>
                  </TraceCollapsibleTrigger>
                  <TraceCollapsibleContent>
                    <SlipPreview printerId={printerId} document={slip.document} />
                  </TraceCollapsibleContent>
                </TraceCollapsible>
                <PrintJobStatus printerId={printerId} printJobId={slip.printJobId} />
              </Trace>
            ))}
            {turn.replyMarkdown && (
              <Streamdown className="agent-answer" isAnimating={false}>
                {turn.replyMarkdown}
              </Streamdown>
            )}
          </MessageContent>
        </Message>
      )}
    </>
  );
}

/** The Chats button in the chat's header, and the list of earlier chats it opens. */
export function ChatsSheet({ printerId, disabled }: { printerId: string; disabled: boolean }) {
  // Next keeps the chat page alive while an earlier chat is open, so the list closes as one opens.
  const [open, setOpen] = useState(false);
  const [chats, setChats] = useState<EarlierChat[] | null>(null);
  const [failure, setFailure] = useState("");
  // Read when the list opens, so a chat just left shows in it.
  async function load() {
    setFailure("");
    setChats(null);
    try {
      const earlier = await listEarlierChatsAction(printerId);
      if (!earlier) throw new Error("Sign in again to see your chats.");
      setChats(earlier);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Your chats could not be loaded. Try again.");
    }
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(opening) => {
        setOpen(opening);
        if (opening) void load();
      }}
    >
      <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Chats" title="Chats" disabled={disabled} />}>
        <History aria-hidden="true" />
      </SheetTrigger>
      <SheetContent side="right" className="chats-sheet">
        <SheetTitle>Chats</SheetTitle>
        {failure ? (
          <p className="error" role="alert">
            {failure}
          </p>
        ) : chats === null ? (
          <div className="stack compact" aria-busy="true">
            <TextPlaceholder width="14em" />
            <TextPlaceholder width="10em" />
          </div>
        ) : chats.length === 0 ? (
          <p className="text-meta">No earlier chats with this printer yet.</p>
        ) : (
          <ul className="chat-list">
            {chats.map((chat) => (
              <EarlierChatRow
                key={chat.id}
                printerId={printerId}
                chat={chat}
                onOpened={() => setOpen(false)}
                onDeleted={() => setChats((current) => current && current.filter((shown) => shown.id !== chat.id))}
              />
            ))}
          </ul>
        )}
        <p className="text-meta">Chats are kept for 90 days after you last use them. Only you can see yours.</p>
      </SheetContent>
    </Sheet>
  );
}

function EarlierChatRow({
  printerId,
  chat,
  onOpened,
  onDeleted,
}: {
  printerId: string;
  chat: EarlierChat;
  onOpened: () => void;
  onDeleted: () => void;
}) {
  const { pending, run, feedback } = useOperation();
  return (
    <li className="list-row">
      <Link className="chat-link" href={`/printers/${printerId}/chats/${chat.id}`} onClick={onOpened}>
        <span className="chat-title">{chat.title}</span>
        <span className="text-meta">
          <ClockTime instant={new Date(chat.lastActiveAt)} form="feed" />
        </span>
      </Link>
      <Confirm
        trigger="Delete"
        triggerLabel={`Delete “${chat.title}”`}
        title="Delete this chat?"
        description="Its words and replies go for good. Slips it printed stay on paper."
        confirm="Delete chat"
        pending={pending}
        onConfirm={() =>
          run(async () => {
            const result = await deleteChatAction(printerId, chat.id);
            if (result.outcome === "refused") throw new Error(result.reason);
            onDeleted();
          })
        }
      />
      {feedback}
    </li>
  );
}

/** Continue on an earlier chat's page: it becomes the open chat, and the chat page opens. */
export function ContinueChat({ printerId, chatId }: { printerId: string; chatId: string }) {
  const { pending, run, feedback } = useOperation();
  return (
    <div className="earlier-chat-actions">
      <Button
        pending={pending}
        onClick={() =>
          run(async () => {
            // Continuing opens the chat page, so reaching this line means it did not continue.
            const refusal = await continueChatAction(printerId, chatId);
            throw new Error(refusal.reason);
          })
        }
      >
        Continue this chat
      </Button>
      {feedback}
    </div>
  );
}
