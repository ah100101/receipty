"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useEveAgent } from "eve/react";
import { ClientError, SessionNotActiveError, TurnFailedError, type EveMessagePart, type EveToolPart } from "eve/client";
import { openInteractions, showsActivity } from "eve/events";
import { MessageScroller } from "@shadcn/react/message-scroller";
import { Streamdown } from "streamdown";
import { ArrowDown, ArrowUp, Mic, Paperclip, Printer as PrinterIcon, SquarePen } from "lucide-react";
import { Avatar, PrinterName, PrinterTile } from "./identity";
import { ChatTranscriptSkeleton } from "./placeholders";
import {
  AgentAttachmentMenu,
  AgentAttachmentStrip,
  UserMessageText,
  buildAgentMessageContent,
  revokeAttachmentPreviews,
  type AgentAttachment,
  type AgentFileAttachment,
  type AgentNoteAttachment,
  type AgentTodoAttachment,
} from "./agent-attachments";
import { MonthlyAllowance, useNotifyAllowanceExhausted } from "./monthly-allowance";
import { PageHeader } from "./page-frame";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent } from "@/components/ui/message";
import { agentAccessTokenAction, printOwnWordsAction, restartAgentThreadAction } from "@/lib/agent/actions";
import type { SavedChatTurn } from "@/lib/agent/chats";
import type { AllowanceSnapshot } from "@/lib/agent/usage";
import { ChatsSheet, SavedTurnMessages } from "./chat-history";
import { PrintJobStatus } from "./chat-slips";
import { AgentToolPart } from "./agent-chat-tools";
import { VoiceComposer, useVoiceInput } from "./voice-recorder";

export type InitialAgentAccessToken = { token: string; timeZone: string | null };

type AgentChatHeaderControls = {
  resuming: boolean;
  canStartNewChat: boolean;
  startingNewChat: boolean;
  onStartNewChat: () => void;
};

type AgentChatHeaderAllowance = {
  printerId: string;
  allowance: AllowanceSnapshot;
};

type AgentChatHeaderBridge = {
  setControls: (controls: AgentChatHeaderControls | null) => void;
  setAllowance: (allowance: AgentChatHeaderAllowance | null) => void;
};

const AgentChatHeaderContext = createContext<AgentChatHeaderBridge | null>(null);

/**
 * Renders the printer's chat header immediately from cached printer/allowance metadata while the
 * live chat body streams in below. The mounted thread registers its Chats, New chat and live balance.
 */
export function AgentChatHeaderFrame({
  printerId,
  printer,
  allowance,
  children,
}: {
  printerId: string;
  printer: { name: string; icon: string; color: string };
  allowance: AllowanceSnapshot;
  children: ReactNode;
}) {
  const [controls, setControls] = useState<AgentChatHeaderControls | null>(null);
  const [liveAllowance, setLiveAllowance] = useState<AgentChatHeaderAllowance | null>(null);
  const bridge = useMemo(() => ({ setControls, setAllowance: setLiveAllowance }), []);
  const resuming = controls?.resuming ?? true;
  const displayedAllowance = liveAllowance?.printerId === printerId ? liveAllowance.allowance : allowance;
  return (
    <AgentChatHeaderContext value={bridge}>
      <PageHeader
        icon={<PrinterTile printer={printer} size={40} />}
        title={<PrinterName name={printer.name} />}
        action={
          <>
            <MonthlyAllowance
              allowanceUsd={displayedAllowance.allowanceUsd}
              spentUsd={displayedAllowance.spentUsd}
              renewsAt={displayedAllowance.renewsAt}
            />
            <ChatsSheet printerId={printerId} disabled={resuming} />
            <Button
              variant="ghost"
              size="icon"
              aria-label="New chat"
              title="New chat"
              pending={controls?.startingNewChat ?? false}
              disabled={resuming || !(controls?.canStartNewChat ?? false)}
              onClick={() => controls?.onStartNewChat()}
            >
              <SquarePen aria-hidden="true" />
            </Button>
          </>
        }
      />
      {children}
    </AgentChatHeaderContext>
  );
}

/**
 * The person's private chat with one printer. A new key starts a fresh hook when the chat is replaced.
 * A chat continued from an earlier one shows that chat's saved turns above its own.
 */
export function AgentChat({
  userId,
  printerId,
  printer,
  person,
  eveSessionId,
  initialAccessToken,
  earlierTurns,
  allowance,
}: {
  userId: string;
  printerId: string;
  printer: { name: string; icon: string; color: string };
  person: { name: string; photoMediaId: string | null };
  eveSessionId: string;
  initialAccessToken: InitialAgentAccessToken;
  earlierTurns: SavedChatTurn[];
  allowance: AllowanceSnapshot;
}) {
  // New chat replaces the session the page opened with. Next keeps this page alive while the person
  // is elsewhere, so a different session from the server, such as a continued chat, takes over.
  const [newChat, setNewChat] = useState<{ replacing: string; eveSessionId: string } | null>(null);
  const sessionId = newChat?.replacing === eveSessionId ? newChat.eveSessionId : eveSessionId;
  return (
    <Thread
      key={sessionId}
      userId={userId}
      printerId={printerId}
      printer={printer}
      person={person}
      sessionId={sessionId}
      initialAccessToken={sessionId === eveSessionId ? initialAccessToken : null}
      earlierTurns={sessionId === eveSessionId ? earlierTurns : []}
      allowance={allowance}
      onStartOver={async () => {
        const replacement = await restartAgentThreadAction(printerId);
        if (!replacement) throw new Error("Sign in again to start a new chat.");
        setNewChat({ replacing: eveSessionId, eveSessionId: replacement });
      }}
    />
  );
}

function isVisibleToolPart(part: EveMessagePart): part is EveToolPart {
  return part.type === "tool" && showsActivity(part);
}

function Thread({
  userId,
  printerId,
  printer,
  person,
  sessionId,
  initialAccessToken,
  earlierTurns,
  allowance,
  onStartOver,
}: {
  userId: string;
  printerId: string;
  printer: { name: string; icon: string; color: string };
  person: { name: string; photoMediaId: string | null };
  sessionId: string;
  initialAccessToken: InitialAgentAccessToken | null;
  earlierTurns: SavedChatTurn[];
  allowance: AllowanceSnapshot;
  onStartOver: () => Promise<void>;
}) {
  const router = useRouter();
  const printerName = printer.name;
  const allowanceBaseKey = `${allowance.spentUsd}:${allowance.exhausted}:${allowance.renewsAt}`;
  const [overrideAllowance, setOverrideAllowance] = useState<{
    baseKey: string;
    allowance: AllowanceSnapshot;
  } | null>(null);
  const liveAllowance = overrideAllowance?.baseKey === allowanceBaseKey ? overrideAllowance.allowance : allowance;
  const allowanceExhausted = liveAllowance.exhausted;

  useNotifyAllowanceExhausted({
    userId,
    printerId,
    printerName,
    exhausted: allowanceExhausted,
    renewsAt: liveAllowance.renewsAt,
  });

  // The agent service accepts a short-lived token that this app signs. eve asks for it before every request.
  const initialToken = useRef<InitialAgentAccessToken | null>(initialAccessToken);
  const accessToken = useRef<{ token: string; refreshAfter: number } | null>(null);
  const [auth] = useState(() => ({
    bearer: async () => {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (initialToken.current) {
        const seeded = initialToken.current;
        initialToken.current = null;
        if (seeded.timeZone === timeZone) {
          accessToken.current = { token: seeded.token, refreshAfter: Date.now() + 8 * 60_000 };
        }
        // Stream catch-up does not read timeZone, so even on a first visit before the cookie exists
        // the stream opens immediately; any subsequent send mints a token carrying the browser's zone.
        return seeded.token;
      }
      if (!accessToken.current || Date.now() > accessToken.current.refreshAfter) {
        const token = await agentAccessTokenAction(printerId, timeZone);
        if (!token) throw new Error("Sign in again to keep chatting.");
        accessToken.current = { token, refreshAfter: Date.now() + 8 * 60_000 };
      }
      return accessToken.current.token;
    },
  }));
  const agent = useEveAgent({
    initialSession: { sessionId, streamIndex: 0 },
    resume: true,
    auth,
    onFinish: () => router.refresh(),
  });
  const resuming = agent.status === "resuming";
  // A continued chat's session holds the earlier turns as imported text. earlierTurns shows them
  // as they were, with their slips.
  const messages = agent.messages.filter((message) => !message.metadata?.imported);
  // True only while an optimistic user message is in flight to Eve (prevents countdown-vs-steering races
  // without disabling Pause autofocus during normal turn-pause commits).
  const steeringPending = agent.messages.some(
    (message) => message.role === "user" && message.metadata?.optimistic === true && message.metadata?.status === "submitted",
  );

  const [prompt, setPrompt] = useState("");
  const promptRef = useRef("");
  const [draftPendingPrintConfirmation, setDraftPendingPrintConfirmation] = useState(false);
  const [attachments, setAttachments] = useState<AgentAttachment[]>([]);
  const attachmentsRef = useRef<AgentAttachment[]>([]);
  useEffect(() => {
    promptRef.current = prompt;
  }, [prompt]);
  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);
  useEffect(() => {
    return () => revokeAttachmentPreviews(attachmentsRef.current);
  }, []);
  const promptField = useRef<HTMLTextAreaElement>(null);
  const [failure, setFailure] = useState("");
  const [startingNewChat, startNewChatTransition] = useTransition();
  const [printingOwnWords, startOwnWordsPrint] = useTransition();
  const [ownWordsPrints, setOwnWordsPrints] = useState<{ words: string; printJobId: string }[]>([]);

  const applyLiveAllowance = useCallback(
    (nextAllowance: AllowanceSnapshot, hasExistingDraft = false) => {
      setOverrideAllowance({ baseKey: allowanceBaseKey, allowance: nextAllowance });
      if (!allowanceExhausted && nextAllowance.exhausted) {
        if (hasExistingDraft || promptRef.current.trim().length > 0 || attachmentsRef.current.length > 0) {
          setDraftPendingPrintConfirmation(true);
        }
        router.refresh();
      }
    },
    [allowanceBaseKey, allowanceExhausted, router],
  );

  const markAllowanceExhausted = useCallback(
    (nextAllowance?: AllowanceSnapshot, hasExistingDraft = false) => {
      const exhaustedSnapshot = nextAllowance ?? {
        ...liveAllowance,
        spentUsd: Math.max(liveAllowance.spentUsd, liveAllowance.allowanceUsd),
        exhausted: true,
      };
      applyLiveAllowance(exhaustedSnapshot, hasExistingDraft);
    },
    [applyLiveAllowance, liveAllowance],
  );

  const focusPromptAtEnd = useCallback(() => {
    window.requestAnimationFrame(() => {
      const promptTextarea = promptField.current;
      if (!promptTextarea) return;
      promptTextarea.focus();
      promptTextarea.setSelectionRange(promptTextarea.value.length, promptTextarea.value.length);
    });
  }, []);

  const handleVoiceTranscript = useCallback(
    (transcript: string) => {
      promptRef.current = transcript;
      setFailure("");
      setPrompt(transcript);
      focusPromptAtEnd();
    },
    [focusPromptAtEnd],
  );

  const voice = useVoiceInput({
    printerId,
    onTranscript: handleVoiceTranscript,
    onError: setFailure,
    onAllowanceChange: (nextAllowance) => applyLiveAllowance(nextAllowance),
    onExhausted: (nextAllowance) => markAllowanceExhausted(nextAllowance),
    onRestoreFocus: focusPromptAtEnd,
  });
  const showVoiceTrigger = voice.supported && !allowanceExhausted && !prompt.trim() && attachments.length === 0;

  function addFileAttachments(files: AgentFileAttachment[]) {
    setAttachments((current) => [...current, ...files]);
  }

  function toggleContextAttachment(item: AgentNoteAttachment | AgentTodoAttachment) {
    setAttachments((current) => {
      const exists = current.some((candidate) => candidate.kind === item.kind && candidate.id === item.id);
      if (exists) return current.filter((candidate) => !(candidate.kind === item.kind && candidate.id === item.id));
      return [...current, item];
    });
  }

  function removeAttachment(target: AgentAttachment) {
    if (target.kind === "file" && target.previewUrl) URL.revokeObjectURL(target.previewUrl);
    setAttachments((current) =>
      current.filter((candidate) => !(candidate.kind === target.kind && candidate.id === target.id)),
    );
  }

  function submit() {
    const text = prompt.trim();
    const attached = allowanceExhausted ? [] : attachments;
    if (!text && !attached.length) {
      setFailure(allowanceExhausted ? "Write a receipt first." : "Write a message or attach something first.");
      promptField.current?.focus();
      return;
    }
    setDraftPendingPrintConfirmation(false);
    setPrompt("");
    if (attached.length) setAttachments([]);
    send(text, attached);
  }

  function send(text: string, attached: AgentAttachment[] = []) {
    setFailure("");
    // Words and attachments that fail to go come back to the composer, so nothing is lost.
    const giveBack = (message: string) => {
      setPrompt((current) => current || text);
      if (attached.length) setAttachments((current) => (current.length ? current : attached));
      setFailure(message);
    };
    if (!allowanceExhausted) {
      const content = buildAgentMessageContent(text, attached);
      agent
        .send(content)
        .then(() => revokeAttachmentPreviews(attached))
        .catch((error: unknown) => {
          setPrompt((current) => current || text);
          if (attached.length) setAttachments((current) => (current.length ? current : attached));
          if (ClientError.is(error) && error.status === 429) {
            markAllowanceExhausted(undefined, true);
            return;
          }
          // useEveAgent already surfaces ClientError via agent.error.
          if (!ClientError.is(error)) setFailure(error instanceof Error ? error.message : "Could not send. Try again.");
        });
      return;
    }
    startOwnWordsPrint(async () => {
      try {
        const result = await printOwnWordsAction(printerId, text, crypto.randomUUID());
        if (result.outcome === "printed")
          setOwnWordsPrints((prints) => [...prints, { words: text, printJobId: result.printJobId }]);
        else giveBack(result.reason);
      } catch (error) {
        giveBack(error instanceof Error ? error.message : "Could not print. Try again.");
      }
    });
  }

  /** Answers a tool call that waits for the person: a print's countdown, a draft for other people, or a question. */
  async function decide(call: EveToolPart, optionId: string) {
    if (!call.interaction) throw new Error("This is no longer waiting for an answer.");
    await agent.respond([{ interactionId: call.interaction.interactionId, optionId }]);
  }

  /** Ends this conversation, which lets eve delete its transcript, and opens an empty one. Memory is kept. */
  async function startNewChat() {
    setFailure("");
    try {
      await agent.end();
    } catch (error) {
      // A session eve has already ended needs no ending, so starting over is still right. Anything else is a failure.
      if (!SessionNotActiveError.is(error) || error.retryable) throw error;
    }
    await onStartOver();
  }
  const reportFailure = (error: unknown) => setFailure(error instanceof Error ? error.message : "Something went wrong. Try again.");

  const visibleMessages = messages
    .map((message) => ({
      message,
      visibleParts: message.parts.filter(
        (part) => part.type === "text" || part.type === "file" || isVisibleToolPart(part),
      ),
    }))
    .filter((entry) => entry.visibleParts.length > 0);
  // Keep agent.status === "busy" (rather than activity(view)) so thinking feedback appears on frame 1 before SSE turn.started.
  const agentBusy = !allowanceExhausted && (steeringPending || agent.status === "busy");
  const hasOpenInteraction = openInteractions(agent.view).length > 0;
  const lastEntry = visibleMessages.at(-1);
  const lastPart = lastEntry?.visibleParts.at(-1);
  const tailToolRunning =
    lastPart?.type === "tool" && (lastPart.state === "running" || lastPart.state === "streaming");
  const tailStreamingText =
    lastEntry?.message.role === "assistant" && lastPart?.type === "text" && lastPart.text.trim().length > 0;
  // Immediate visual acknowledgment the moment a message is sent, and between tool calls while thinking.
  const showPendingAssistantRow =
    agentBusy && !hasOpenInteraction && (!lastEntry || lastEntry.message.role === "user");
  const showInlineThinking =
    agentBusy && !hasOpenInteraction && lastEntry?.message.role === "assistant" && !tailToolRunning && !tailStreamingText;

  const showTranscriptSkeleton =
    resuming && !agent.error && !earlierTurns.length && !visibleMessages.length && !ownWordsPrints.length;
  const empty =
    !resuming && !steeringPending && !earlierTurns.length && !visibleMessages.length && !ownWordsPrints.length;

  const headerBridge = useContext(AgentChatHeaderContext);
  const startNewChatActionRef = useRef(() => {});
  useEffect(() => {
    startNewChatActionRef.current = () => startNewChatTransition(() => startNewChat().catch(reportFailure));
  });
  const triggerStartNewChat = useCallback(() => startNewChatActionRef.current(), []);
  useEffect(() => {
    if (!headerBridge) return;
    headerBridge.setControls({
      resuming,
      canStartNewChat: !empty,
      startingNewChat,
      onStartNewChat: triggerStartNewChat,
    });
    return () => headerBridge.setControls(null);
  }, [headerBridge, resuming, empty, startingNewChat, triggerStartNewChat]);
  useEffect(() => {
    if (!headerBridge) return;
    headerBridge.setAllowance({ printerId, allowance: liveAllowance });
    return () => headerBridge.setAllowance(null);
  }, [headerBridge, liveAllowance, printerId]);

  return (
    <div className="agent-workspace">
        <MessageScroller.Provider autoScroll defaultScrollPosition="end">
          <MessageScroller.Root className="agent-transcript">
            <MessageScroller.Viewport className="agent-viewport" aria-label="Private conversation" tabIndex={0}>
              <MessageScroller.Content className="agent-messages" aria-busy={resuming || agentBusy}>
                {showTranscriptSkeleton && <ChatTranscriptSkeleton />}
                {empty && (
                  <Empty className="agent-empty">
                    <EmptyHeader>
                      <div className="agent-empty-icon">
                        <PrinterTile printer={printer} size={40} />
                      </div>
                      <EmptyTitle className="agent-greeting">
                        {allowanceExhausted
                          ? "Your allowance is used up. You can still print your words."
                          : "What can I help with?"}
                      </EmptyTitle>
                    </EmptyHeader>
                    {!allowanceExhausted && (
                      <EmptyContent className="agent-starters">
                        <Button variant="outline" size="sm" onClick={() => send("Help me plan dinner tonight")}>
                          Plan dinner tonight
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => send("Help me think through an idea")}>
                          Think through an idea
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => send("Print a quick checklist for today")}>
                          Print a checklist
                        </Button>
                      </EmptyContent>
                    )}
                  </Empty>
                )}
                {earlierTurns.map((turn) => (
                  <MessageScroller.Item key={turn.id} messageId={turn.id} className="saved-turn">
                    <SavedTurnMessages printerId={printerId} printer={printer} person={person} turn={turn} />
                  </MessageScroller.Item>
                ))}
                {visibleMessages.map(({ message, visibleParts }, messageIndex) => {
                  const isTailAssistant = messageIndex === visibleMessages.length - 1 && message.role === "assistant";
                  const tileActive = isTailAssistant && agentBusy && !hasOpenInteraction;
                  return (
                    <MessageScroller.Item key={message.id} messageId={message.id}>
                      <Message align={message.role === "user" ? "end" : "start"}>
                        {message.role === "user" ? (
                          <Avatar name={person.name} color={printer.color} photoMediaId={person.photoMediaId} />
                        ) : (
                          <span className="agent-avatar-wrap" data-active={tileActive || undefined}>
                            <PrinterTile printer={printer} size={28} />
                          </span>
                        )}
                        <MessageContent>
                          <span className="sr-only">{message.role === "user" ? "You" : printerName}</span>
                          {visibleParts.map((part, index) => {
                            if (part.type === "text")
                              return message.role === "user" ? (
                                <UserMessageText key={part.id ?? index} text={part.text} />
                              ) : (
                                <Streamdown
                                  key={part.id ?? index}
                                  className="agent-answer"
                                  isAnimating={part.state === "streaming"}
                                >
                                  {part.text}
                                </Streamdown>
                              );
                            if (part.type === "file") {
                              const label = part.filename || part.mediaType;
                              return part.mediaType.startsWith("image/") && part.url ? (
                                <figure key={`${label}-${index}`} className="agent-user-image">
                                  <img src={part.url} alt={label} />
                                  {part.filename && <figcaption className="text-meta">{part.filename}</figcaption>}
                                </figure>
                              ) : (
                                <span key={`${label}-${index}`} className="agent-user-file">
                                  <Paperclip size={14} aria-hidden="true" />
                                  <span>{label}</span>
                                </span>
                              );
                            }
                            if (!isVisibleToolPart(part)) return null;
                            return (
                              <AgentToolPart
                                key={part.callId}
                                call={part}
                                printerId={printerId}
                                resuming={resuming}
                                onDecide={decide}
                              />
                            );
                          })}
                          {isTailAssistant && showInlineThinking && (
                            <div className="agent-thinking" role="status" aria-live="polite" aria-label={`${printerName} is thinking`}>
                              <span aria-hidden="true" />
                              <span aria-hidden="true" />
                              <span aria-hidden="true" />
                            </div>
                          )}
                        </MessageContent>
                      </Message>
                    </MessageScroller.Item>
                  );
                })}
                {showPendingAssistantRow && (
                  <MessageScroller.Item key="agent-thinking-pending" messageId="agent-thinking-pending">
                    <Message align="start">
                      <span className="agent-avatar-wrap" data-active="true">
                        <PrinterTile printer={printer} size={28} />
                      </span>
                      <MessageContent>
                        <span className="sr-only">{printerName}</span>
                        <div className="agent-thinking" role="status" aria-live="polite" aria-label={`${printerName} is thinking`}>
                          <span aria-hidden="true" />
                          <span aria-hidden="true" />
                          <span aria-hidden="true" />
                        </div>
                      </MessageContent>
                    </Message>
                  </MessageScroller.Item>
                )}
                {ownWordsPrints.map((print) => (
                  <MessageScroller.Item key={print.printJobId} messageId={print.printJobId}>
                    <Message align="end">
                      <Avatar name={person.name} color={printer.color} photoMediaId={person.photoMediaId} />
                      <MessageContent>
                        <span className="sr-only">You</span>
                        <Bubble align="end" variant="muted">
                          <BubbleContent>{print.words}</BubbleContent>
                        </Bubble>
                        <PrintJobStatus printerId={printerId} printJobId={print.printJobId} />
                      </MessageContent>
                    </Message>
                  </MessageScroller.Item>
                ))}
                {agent.error && (
                  <div className="stack compact" role="alert">
                    <p className="error">{agent.error.message}</p>
                    {/* A failed turn or 429 allowance limit leaves the session usable. Anything else means this session is gone. */}
                    {!TurnFailedError.is(agent.error) && !(ClientError.is(agent.error) && agent.error.status === 429) && (
                      <div className="actions">
                        <Button
                          variant="outline"
                          pending={startingNewChat}
                          onClick={() => startNewChatTransition(() => startNewChat().catch(reportFailure))}
                        >
                          Start a new chat
                        </Button>
                      </div>
                    )}
                  </div>
                )}
                {failure && (
                  <p className="error" role="alert">
                    {failure}
                  </p>
                )}
              </MessageScroller.Content>
            </MessageScroller.Viewport>
            <MessageScroller.Button
              className="agent-scroll-end"
              direction="end"
              behavior="instant"
              aria-label="Scroll to latest message"
              render={<Button size="icon" variant="outline" className="bg-surface" />}
            >
              <ArrowDown aria-hidden="true" />
            </MessageScroller.Button>
          </MessageScroller.Root>
        </MessageScroller.Provider>
        <form
          className="agent-composer"
          onSubmit={(event) => {
            event.preventDefault();
            if (voice.active) return;
            submit();
          }}
        >
          <InputGroup
            className="agent-input"
            data-voice-active={voice.active || undefined}
            data-voice-state={voice.active ? voice.phase : undefined}
          >
            {voice.phase === "recording" || voice.phase === "transcribing" ? (
              <VoiceComposer
                phase={voice.phase}
                elapsedSeconds={voice.elapsedSeconds}
                deadlineWarningSeconds={voice.deadlineWarningSeconds}
                analyserRef={voice.analyserRef}
                waveformSamplesRef={voice.waveformSamplesRef}
                onCancel={() => voice.cancel(true)}
                onConfirm={voice.stopAndTranscribe}
              />
            ) : (
              <>
                {(!allowanceExhausted || attachments.length > 0) && (
                  <AgentAttachmentStrip attachments={attachments} disabled={resuming || voice.busy} onRemove={removeAttachment} />
                )}
                <InputGroupTextarea
                  ref={promptField}
                  rows={1}
                  aria-label={"Message " + printerName}
                  name="prompt"
                  value={prompt}
                  disabled={resuming || voice.starting}
                  placeholder={allowanceExhausted ? "Write a receipt…" : "Message " + printerName + "…"}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setPrompt(nextValue);
                    if (!nextValue.trim()) setDraftPendingPrintConfirmation(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      if (allowanceExhausted && draftPendingPrintConfirmation) {
                        setFailure(
                          "Your monthly token limit was reached. Clear this draft or click Print to print your words.",
                        );
                        return;
                      }
                      event.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <div className="agent-input-actions">
                  {!allowanceExhausted ? (
                    <AgentAttachmentMenu
                      attachments={attachments}
                      disabled={resuming || voice.starting}
                      onAddFiles={addFileAttachments}
                      onToggleContext={toggleContextAttachment}
                      onError={setFailure}
                    />
                  ) : (
                    <span />
                  )}
                  {showVoiceTrigger ? (
                    <Button
                      size="icon"
                      type="button"
                      aria-label="Voice input"
                      title="Voice input"
                      pending={voice.starting}
                      disabled={resuming}
                      onClick={voice.startRecording}
                    >
                      <Mic aria-hidden="true" />
                    </Button>
                  ) : (
                    <Button
                      size="icon"
                      type="submit"
                      aria-label={allowanceExhausted ? "Print my words" : "Send"}
                      pending={printingOwnWords}
                      disabled={resuming}
                    >
                      {allowanceExhausted ? <PrinterIcon aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
                    </Button>
                  )}
                </div>
              </>
            )}
          </InputGroup>
        </form>
      </div>
  );
}
