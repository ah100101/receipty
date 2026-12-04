"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useEveAgent } from "eve/react";
import { ClientError, SessionNotActiveError, TurnFailedError, type EveMessagePart } from "eve/client";
import { MessageScroller } from "@shadcn/react/message-scroller";
import { Streamdown } from "streamdown";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  FileText,
  Globe,
  NotebookPen,
  Printer as PrinterIcon,
  Search,
  Send,
  SquarePen,
  Terminal,
} from "lucide-react";
import { Avatar, PrinterName, PrinterTile } from "./identity";
import { ComposerMenu } from "./composer-menu";
import { MonthlyAllowance } from "./monthly-allowance";
import { PageHeader } from "./page-frame";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent } from "@/components/ui/message";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { agentAccessTokenAction, printOwnWordsAction, restartAgentThreadAction } from "@/lib/agent/actions";
import type { MessageAudience } from "@receipty/shared/message-audience";
import { SlipCountdown } from "./slip-countdown";
import { useOperation } from "./use-operation";
import type { SavedChatTurn } from "@/lib/agent/chats";
import { ChatsSheet, SavedTurnMessages } from "./chat-history";
import { PrintJobStatus, SlipPreview } from "./chat-slips";
import { TextPlaceholder } from "./placeholders";

type ToolPart = Extract<EveMessagePart, { type: "tool" }>;

export type AgentChatAllowance = { allowanceUsd: number; spentUsd: number; renewsAt: string; exhausted: boolean };

/**
 * The person's private chat with one printer. A new key starts a fresh hook when the chat is replaced.
 * A chat continued from an earlier one shows that chat's saved turns above its own.
 */
export function AgentChat({
  printerId,
  printer,
  person,
  eveSessionId,
  earlierTurns,
  allowance,
}: {
  printerId: string;
  printer: { name: string; icon: string; color: string };
  person: { name: string; photoMediaId: string | null };
  eveSessionId: string;
  earlierTurns: SavedChatTurn[];
  allowance: AgentChatAllowance;
}) {
  // New chat replaces the session the page opened with. Next keeps this page alive while the person
  // is elsewhere, so a different session from the server, such as a continued chat, takes over.
  const [newChat, setNewChat] = useState<{ replacing: string; eveSessionId: string } | null>(null);
  const sessionId = newChat?.replacing === eveSessionId ? newChat.eveSessionId : eveSessionId;
  return (
    <Thread
      key={sessionId}
      printerId={printerId}
      printer={printer}
      person={person}
      sessionId={sessionId}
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

function Thread({
  printerId,
  printer,
  person,
  sessionId,
  earlierTurns,
  allowance,
  onStartOver,
}: {
  printerId: string;
  printer: { name: string; icon: string; color: string };
  person: { name: string; photoMediaId: string | null };
  sessionId: string;
  earlierTurns: SavedChatTurn[];
  allowance: AgentChatAllowance;
  onStartOver: () => Promise<void>;
}) {
  const allowanceExhausted = allowance.exhausted;
  const printerName = printer.name;
  // The agent service accepts a short-lived token that this app signs. eve asks for it before every request.
  const accessToken = useRef<{ token: string; refreshAfter: number } | null>(null);
  const [auth] = useState(() => ({
    bearer: async () => {
      if (!accessToken.current || Date.now() > accessToken.current.refreshAfter) {
        const token = await agentAccessTokenAction(printerId, Intl.DateTimeFormat().resolvedOptions().timeZone);
        if (!token) throw new Error("Sign in again to keep chatting.");
        accessToken.current = { token, refreshAfter: Date.now() + 8 * 60_000 };
      }
      return accessToken.current.token;
    },
  }));
  const agent = useEveAgent({ initialSession: { sessionId, streamIndex: 0 }, resume: true, auth });
  const resuming = agent.status === "resuming";
  // A continued chat's session holds the earlier turns as imported text. earlierTurns shows them
  // as they were, with their slips.
  const messages = agent.messages.filter((message) => !message.metadata?.imported);

  const [prompt, setPrompt] = useState("");
  const promptField = useRef<HTMLTextAreaElement>(null);
  const [failure, setFailure] = useState("");
  const [sendingSteering, setSendingSteering] = useState(false);
  const [startingNewChat, startNewChatTransition] = useTransition();
  const [printingOwnWords, startOwnWordsPrint] = useTransition();
  const [ownWordsPrints, setOwnWordsPrints] = useState<{ words: string; printJobId: string }[]>([]);

  // Prints that were waiting when this page opened. They are not counted down, because the person may
  // be coming back to them days later. They decide them by hand.
  const [waitingAtOpen, setWaitingAtOpen] = useState<ReadonlySet<string> | null>(null);
  if (!resuming && waitingAtOpen === null)
    setWaitingAtOpen(
      new Set(
        agent.messages.flatMap((message) =>
          message.parts
            .filter(
              (part): part is ToolPart =>
                part.type === "tool" && isPrintSlipTool(part.name) && part.interaction?.status === "open",
            )
            .map((part) => part.callId),
        ),
      ),
    );

  function submit() {
    const text = prompt.trim();
    if (!text) {
      setFailure("Write a message first.");
      promptField.current?.focus();
      return;
    }
    setPrompt("");
    send(text);
  }

  function send(text: string) {
    setFailure("");
    // Words that fail to go come back to the message box, so nothing is lost.
    const giveBack = (message: string) => {
      setPrompt((current) => current || text);
      setFailure(message);
    };
    if (!allowanceExhausted) {
      setSendingSteering(true);
      agent
        .send(text)
        .catch((error: unknown) => {
          setPrompt((current) => current || text);
          // useEveAgent already surfaces ClientError (such as 429 allowance exhaustion) via agent.error.
          if (!ClientError.is(error)) setFailure(error instanceof Error ? error.message : "Could not send. Try again.");
        })
        .finally(() => setSendingSteering(false));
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
  async function decide(call: ToolPart, optionId: string) {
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
      visibleParts: message.parts.filter((part) => part.type === "text" || isVisibleToolPart(part)),
    }))
    .filter((entry) => entry.visibleParts.length > 0);
  const agentBusy = !allowanceExhausted && (sendingSteering || agent.status === "busy");
  const hasOpenInteraction = messages.some((message) =>
    message.parts.some((part) => part.type === "tool" && part.interaction?.status === "open"),
  );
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

  const empty =
    !resuming && !sendingSteering && !earlierTurns.length && !visibleMessages.length && !ownWordsPrints.length;

  return (
    <>
    <PageHeader
      icon={<PrinterTile printer={printer} size={40} />}
      title={<PrinterName name={printerName} />}
      action={
        <>
          <MonthlyAllowance allowanceUsd={allowance.allowanceUsd} spentUsd={allowance.spentUsd} renewsAt={allowance.renewsAt} />
          <ChatsSheet printerId={printerId} disabled={resuming} />
          <Button
            variant="ghost"
            size="icon"
            aria-label="New chat"
            title="New chat"
            pending={startingNewChat}
            disabled={resuming || empty}
            onClick={() => startNewChatTransition(() => startNewChat().catch(reportFailure))}
          >
            <SquarePen aria-hidden="true" />
          </Button>
        </>
      }
    />
    <div className="agent-workspace">
      <MessageScroller.Provider autoScroll defaultScrollPosition="end">
        <MessageScroller.Root className="agent-transcript">
          <MessageScroller.Viewport className="agent-viewport" aria-label="Private conversation" tabIndex={0}>
            <MessageScroller.Content className="agent-messages" aria-busy={resuming || agentBusy}>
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
                              <Bubble key={part.id ?? index} align="end" variant="muted">
                                <BubbleContent>{part.text}</BubbleContent>
                              </Bubble>
                            ) : (
                              <Streamdown
                                key={part.id ?? index}
                                className="agent-answer"
                                isAnimating={agent.status === "busy" && message === messages.at(-1)}
                              >
                                {part.text}
                              </Streamdown>
                            );
                          if (!isVisibleToolPart(part)) return null;
                          if (part.name === "ask_question")
                            return (
                              <QuestionCall
                                key={part.callId}
                                call={part}
                                disabled={resuming}
                                onAnswer={(optionId) => decide(part, optionId)}
                              />
                            );
                          if (part.name === "send_group_message")
                            return (
                              <GroupMessageCall
                                key={part.callId}
                                call={part}
                                disabled={resuming}
                                onDecide={(optionId) => decide(part, optionId)}
                              />
                            );
                          if (part.name === "cancel_print_job" || part.name === "receipty__cancel_print_job")
                            return (
                              <CancelPrintJobCall
                                key={part.callId}
                                call={part}
                                disabled={resuming}
                                onDecide={(optionId) => decide(part, optionId)}
                              />
                            );
                          if (!isPrintSlipTool(part.name))
                            return (
                              <Trace
                                key={part.callId}
                                className="agent-trace"
                                data-active={part.state === "running" || part.state === "streaming" || undefined}
                              >
                                <TraceLine>
                                  <TraceIcon>{activityIcon(part.name)}</TraceIcon>
                                  <TraceTitle>{activityLabel(part)}</TraceTitle>
                                </TraceLine>
                              </Trace>
                            );
                          // The slip stays folded until the person opens it, so it is a surprise on paper.
                          const document = slipDocument(part);
                          return (
                            <Trace key={part.callId} className="print-tool">
                              <TraceCollapsible>
                                <TraceCollapsibleTrigger disabled={document === undefined}>
                                  <TraceLine>
                                    <TraceIcon>
                                      <PrinterIcon />
                                    </TraceIcon>
                                    <TraceTitle>Print a slip</TraceTitle>
                                  </TraceLine>
                                </TraceCollapsibleTrigger>
                                <TraceCollapsibleContent>
                                  {document !== undefined && <SlipPreview printerId={printerId} document={document} />}
                                </TraceCollapsibleContent>
                              </TraceCollapsible>
                              <PrintCallStatus
                                call={part}
                                printerId={printerId}
                                countsDown={!waitingAtOpen?.has(part.callId) && !sendingSteering}
                                disabled={resuming || sendingSteering}
                                onDecide={(optionId) => decide(part, optionId)}
                              />
                            </Trace>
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
          submit();
        }}
      >
        <InputGroup className="agent-input">
          <InputGroupTextarea
            ref={promptField}
            rows={1}
            aria-label={"Message " + printerName}
            name="prompt"
            value={prompt}
            disabled={resuming}
            placeholder={allowanceExhausted ? "Write a slip…" : "Message " + printerName + "…"}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="agent-input-actions">
            <ComposerMenu captureBase={"/printers/" + printerId} />
            <Button
              size="icon"
              type="submit"
              aria-label={allowanceExhausted ? "Print my words" : "Send"}
              pending={printingOwnWords}
              disabled={resuming}
            >
              {allowanceExhausted ? <PrinterIcon aria-hidden="true" /> : <ArrowUp aria-hidden="true" />}
            </Button>
          </div>
        </InputGroup>
      </form>
    </div>
    </>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Excludes hidden tools and framework control calls such as eve__task_wait / eve__task_cancel. */
function isVisibleToolPart(part: EveMessagePart): part is ToolPart {
  return part.type === "tool" && !part.hidden && part.kind !== "control";
}

function isPrintSlipTool(name: string): boolean {
  return name === "print_on_my_printer" || name === "receipty__print_document";
}

function isTerminalError(state: ToolPart["state"]): boolean {
  return state === "failed" || state === "cancelled" || state === "rejected";
}

function activityIcon(name: string) {
  if (name === "web_search" || name === "web_fetch") return <Globe />;
  if (name.startsWith("schedule__tasks__")) return <CalendarClock />;
  if (
    name === "preview_document" ||
    name === "list_print_jobs" ||
    name === "get_print_job" ||
    name === "get_printer_status" ||
    name === "cancel_print_job" ||
    name.startsWith("receipty__")
  )
    return <PrinterIcon />;
  if (name === "bash") return <Terminal />;
  if (name === "read_file" || name === "write_file" || name === "edit_file" || name === "glob" || name === "grep")
    return <FileText />;
  if (name === "eve__search") return <Search />;
  return <NotebookPen />;
}

/** The document a print call carries, preferring the resolved output document (with uploaded mediaIds) once completed. */
function slipDocument(call: ToolPart): unknown {
  if (call.state === "completed" && isRecord(call.output) && "document" in call.output) {
    return call.output.document;
  }
  if (call.state === "streaming" || call.input === undefined) return undefined;
  if (!isRecord(call.input) || !("document" in call.input)) return undefined;
  return call.input.document;
}

/** The job a finished print call queued, or null if the output had an unexpected shape. */
function printJobId(call: ToolPart): string | null {
  if (!isRecord(call.output) || typeof call.output.id !== "string") return null;
  return call.output.id;
}

function previewLengthMillimeters(output: unknown): number | null {
  if (isRecord(output) && typeof output.lengthMillimeters === "number") return output.lengthMillimeters;
  if (Array.isArray(output)) {
    for (const block of output) {
      if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
        const match = /(\d+)\s*mm long/.exec(block.text);
        if (match) return Number(match[1]);
      }
    }
  }
  return null;
}

function phaseLabel(state: ToolPart["state"], labels: { running: string; completed: string; failed: string }): string {
  if (state === "completed") return labels.completed;
  if (isTerminalError(state)) return labels.failed;
  return labels.running;
}

function activityLabel(call: ToolPart): string {
  if (call.name === "personal__save_memory") return "Saved to memory";
  if (call.name === "personal__remove_memory") return "Removed from memory";
  if (call.name === "household__save_memory") return "Saved to the household’s memory";
  if (call.name === "household__remove_memory") return "Removed from the household’s memory";
  const scheduleOperation = /^schedule__tasks__(\w+)$/.exec(call.name)?.[1];
  if (scheduleOperation && scheduleOperation in scheduleActivity)
    return scheduleActivity[scheduleOperation as keyof typeof scheduleActivity];
  if (call.name === "web_search")
    return phaseLabel(call.state, { running: "Searching the web", completed: "Searched the web", failed: "Web search failed" });
  if (call.name === "web_fetch") {
    const page = isRecord(call.input) && typeof call.input.url === "string" ? URL.parse(call.input.url) : null;
    const site = page ? page.hostname.replace(/^www\./, "") : "a page";
    return phaseLabel(call.state, {
      running: `Reading ${site}`,
      completed: `Read ${site}`,
      failed: `Could not read ${site}`,
    });
  }
  if (call.name === "preview_document" || call.name === "receipty__preview_document") {
    if (call.state === "completed") {
      const lengthMm = previewLengthMillimeters(call.output);
      return lengthMm !== null ? `Checked a slip · ${lengthMm} mm long` : "Checked a slip";
    }
    return isTerminalError(call.state) ? "Could not check a slip" : "Checking a slip";
  }
  if (call.name === "list_print_jobs" || call.name === "receipty__list_print_jobs")
    return phaseLabel(call.state, {
      running: "Checking print jobs",
      completed: "Checked print jobs",
      failed: "Could not check print jobs",
    });
  if (call.name === "get_print_job" || call.name === "receipty__get_print_job")
    return phaseLabel(call.state, {
      running: "Checking a print job",
      completed: "Checked a print job",
      failed: "Could not check a print job",
    });
  if (call.name === "get_printer_status" || call.name === "receipty__get_printer_status")
    return phaseLabel(call.state, {
      running: "Checking printer status",
      completed: "Checked printer status",
      failed: "Could not check printer status",
    });
  if (call.name === "eve__search")
    return phaseLabel(call.state, {
      running: "Checking available tools",
      completed: "Checked available tools",
      failed: "Could not check available tools",
    });
  if (call.name === "bash")
    return phaseLabel(call.state, { running: "Running a command", completed: "Ran a command", failed: "Command failed" });
  if (call.name === "read_file")
    return phaseLabel(call.state, { running: "Reading a file", completed: "Read a file", failed: "Could not read a file" });
  if (call.name === "write_file")
    return phaseLabel(call.state, { running: "Writing a file", completed: "Wrote a file", failed: "Could not write a file" });
  if (call.name === "edit_file")
    return phaseLabel(call.state, { running: "Editing a file", completed: "Edited a file", failed: "Could not edit a file" });
  if (call.name === "glob" || call.name === "grep")
    return phaseLabel(call.state, { running: "Searching files", completed: "Searched files", failed: "File search failed" });
  return call.label;
}

/** What each of eve's tools for scheduled tasks (agent/schedules/tasks.ts) did, as the chat says it. */
const scheduleActivity = {
  create: "Scheduled a task",
  get: "Checked a scheduled task",
  list: "Checked scheduled tasks",
  update: "Changed a scheduled task",
  enable: "Resumed a scheduled task",
  disable: "Paused a scheduled task",
  invoke: "Ran a scheduled task now",
  delete: "Deleted a scheduled task",
};

/**
 * A question Eve asked with two or three choices, shown as buttons. Writing a message instead
 * answers it too: eve withdraws the question and Eve reads the message.
 */
function QuestionCall({
  call,
  disabled,
  onAnswer,
}: {
  call: ToolPart;
  disabled: boolean;
  onAnswer: (optionId: string) => Promise<void>;
}) {
  const answering = useOperation();
  const [pressedOptionId, setPressedOptionId] = useState("");
  // The question appears once eve asks it, after the call's input has arrived.
  if (!call.interaction) return null;
  const { prompt, options = [] } = call.interaction.request;
  const answer = call.interaction.answer;
  const answerLabel = answer?.optionId ? options.find((option) => option.id === answer.optionId)?.label : answer?.text;
  return (
    <div className="stack compact">
      <p>{prompt}</p>
      {call.interaction.status === "open" && !answer ? (
        <>
          <div className="actions">
            {options.map((option) => (
              <Button
                key={option.id}
                variant="outline"
                size="sm"
                title={option.description}
                disabled={disabled || (answering.pending && pressedOptionId !== option.id)}
                pending={answering.pending && pressedOptionId === option.id}
                onClick={() => {
                  setPressedOptionId(option.id);
                  answering.run(() => onAnswer(option.id));
                }}
              >
                {option.label}
              </Button>
            ))}
          </div>
          {answering.feedback}
        </>
      ) : (
        answerLabel && <span className="text-meta">You chose {answerLabel}</span>
      )}
    </div>
  );
}

type GroupMessageDraft = { groupId: string; text: string; audience: MessageAudience };

function isMessageAudience(value: unknown): value is MessageAudience {
  if (!isRecord(value)) return false;
  if (value.kind === "everyone") return true;
  if (value.kind === "person") return typeof value.userId === "string";
  return value.kind === "printers" && Array.isArray(value.printerIds) && value.printerIds.every((id) => typeof id === "string");
}

/** The slip a send_group_message call drafted, once its input has arrived whole. */
function groupMessageDraft(call: ToolPart): GroupMessageDraft | undefined {
  if (call.state === "streaming" || call.input === undefined) return undefined;
  const input = call.input;
  if (!isRecord(input) || typeof input.groupId !== "string" || typeof input.text !== "string" || !isMessageAudience(input.audience))
    throw new Error("A send_group_message call has no group, words or audience.");
  return { groupId: input.groupId, text: input.text, audience: input.audience };
}

/**
 * Eve's draft of a slip for other people. Nothing is sent until the person presses the button here.
 * It shows the exact words and where they go, read again from the app when the card opens.
 */
function GroupMessageCall({
  call,
  disabled,
  onDecide,
}: {
  call: ToolPart;
  disabled: boolean;
  onDecide: (optionId: "approve" | "deny") => Promise<void>;
}) {
  const draft = groupMessageDraft(call);
  const chosenOption = call.interaction?.answer?.optionId;
  const waiting = call.interaction?.status === "open" && !chosenOption;
  const approval = useOperation();
  const denial = useOperation();
  const approving = approval.pending || chosenOption === "approve";
  // undefined while it loads, null when the draft can no longer go there or the check failed.
  const [destination, setDestination] = useState<{ groupName: string; audienceLabel: string; printerCount: number } | null>();
  const [destinationFailure, setDestinationFailure] = useState("");
  // The draft is a new object on every render, so the check follows its value: the group, and the audience as text.
  const groupId = draft?.groupId;
  const audienceKey = draft && JSON.stringify(draft.audience);
  useEffect(() => {
    if (!groupId || !audienceKey) return;
    const request = new AbortController();
    fetch(`/api/groups/${encodeURIComponent(groupId)}/describe-audience`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: audienceKey,
      signal: request.signal,
    })
      .then(async (response) => {
        if (response.status === 401) throw new Error("Sign in again to check where this slip goes.");
        if (!response.ok && response.status !== 400 && response.status !== 422)
          throw new Error("Where this slip goes could not be checked. Reload to try again.");
        const body: unknown = await response.json();
        if (request.signal.aborted) return;
        const described = isRecord(body) && isRecord(body.destination) ? body.destination : null;
        if (
          described &&
          typeof described.groupName === "string" &&
          typeof described.audienceLabel === "string" &&
          typeof described.printerCount === "number"
        ) {
          setDestination({
            groupName: described.groupName,
            audienceLabel: described.audienceLabel,
            printerCount: described.printerCount,
          });
        } else {
          setDestination(null);
        }
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        setDestination(null);
        setDestinationFailure(error instanceof Error ? error.message : "Where this slip goes could not be checked. Reload to try again.");
      });
    return () => {
      request.abort();
    };
  }, [groupId, audienceKey]);
  const printers = destination ? `${destination.printerCount} ${destination.printerCount === 1 ? "printer" : "printers"}` : "";
  return (
    <Trace>
      <TraceLine>
        <TraceIcon>
          <Send />
        </TraceIcon>
        <TraceTitle>
          {destination === null ? (
            "Slip for a group"
          ) : (
            <>Slip for {destination ? destination.groupName : <TextPlaceholder width="6em" />}</>
          )}
        </TraceTitle>
      </TraceLine>
      {draft && (
        <article className="slip" data-draft={waiting}>
          {destination !== null && (
            <p className="paper-caption">
              To {destination ? destination.audienceLabel : <TextPlaceholder width="6em" />}
            </p>
          )}
          <hr />
          <p className="paper-text">{draft.text}</p>
        </article>
      )}
      {call.state === "completed" ? (
        <span className="text-meta">Sent{destination ? ` to ${printers} in ${destination.groupName}` : ""}</span>
      ) : call.state === "rejected" || call.state === "cancelled" || chosenOption === "deny" ? (
        <span className="text-meta">Not sent</span>
      ) : call.state === "failed" ? (
        // The transcript is a log, which announces what is added to it.
        <span className="error">{call.error?.message ?? "This slip could not be sent."}</span>
      ) : !call.interaction ? null : destination === null ? (
        <div className="stack compact">
          <p className="error">{destinationFailure || "This slip can no longer go there."}</p>
          <Button
            variant="ghost"
            pending={denial.pending}
            disabled={disabled}
            onClick={() => denial.run(() => onDecide("deny"))}
          >
            Don’t send
          </Button>
          {denial.feedback}
        </div>
      ) : (
        <div className="stack compact">
          <div className="actions">
            <Button
              pending={approving}
              disabled={disabled || !destination || denial.pending}
              onClick={() => approval.run(() => onDecide("approve"))}
            >
              Print to {destination ? printers : <TextPlaceholder width="5em" />}
            </Button>
            <Button
              variant="ghost"
              pending={denial.pending}
              disabled={disabled || approving}
              onClick={() => denial.run(() => onDecide("deny"))}
            >
              Don’t send
            </Button>
          </div>
          {approval.feedback}
          {denial.feedback}
        </div>
      )}
    </Trace>
  );
}

/** Confirmation card before Eve cancels one of the person's pending slips. */
function CancelPrintJobCall({
  call,
  disabled,
  onDecide,
}: {
  call: ToolPart;
  disabled: boolean;
  onDecide: (optionId: "approve" | "deny") => Promise<void>;
}) {
  const chosenOption = call.interaction?.answer?.optionId;
  const approval = useOperation();
  const denial = useOperation();
  const approving = approval.pending || chosenOption === "approve";
  const slipTitle = isRecord(call.input) && typeof call.input.title === "string" && call.input.title.trim() ? call.input.title.trim() : null;
  return (
    <Trace>
      <TraceLine>
        <TraceIcon>
          <PrinterIcon />
        </TraceIcon>
        <TraceTitle>{slipTitle ? `Cancel “${slipTitle}”` : "Cancel a print job"}</TraceTitle>
      </TraceLine>
      {call.state === "completed" ? (
        <span className="text-meta">Print canceled</span>
      ) : call.state === "rejected" || call.state === "cancelled" || chosenOption === "deny" ? (
        <span className="text-meta">Kept in queue</span>
      ) : call.state === "failed" ? (
        <span className="error">{call.error?.message ?? "This print job could not be canceled."}</span>
      ) : !call.interaction ? null : (
        <div className="stack compact">
          <div className="actions">
            <Button
              size="sm"
              variant="destructive"
              pending={approving}
              disabled={disabled || denial.pending}
              onClick={() => approval.run(() => onDecide("approve"))}
            >
              Cancel print
            </Button>
            <Button
              size="sm"
              variant="ghost"
              pending={denial.pending}
              disabled={disabled || approving}
              onClick={() => denial.run(() => onDecide("deny"))}
            >
              Keep it
            </Button>
          </div>
          {approval.feedback}
          {denial.feedback}
        </div>
      )}
    </Trace>
  );
}

/** Where one print call stands: counting down, on its way, printed, stopped or failed. */
function PrintCallStatus({
  call,
  printerId,
  countsDown,
  disabled,
  onDecide,
}: {
  call: ToolPart;
  printerId: string;
  countsDown: boolean;
  disabled: boolean;
  onDecide: (optionId: "approve" | "deny") => Promise<void>;
}) {
  const chosenOption = call.interaction?.answer?.optionId;
  if (call.state === "completed") {
    const id = printJobId(call);
    return id ? <PrintJobStatus printerId={printerId} printJobId={id} /> : <span className="error">Print job ID missing.</span>;
  }
  if (call.state === "rejected" || call.state === "cancelled" || chosenOption === "deny")
    return <span className="text-meta">Print stopped</span>;
  // The transcript is a log, which announces what is added to it.
  if (call.state === "failed") return <span className="error">{call.error?.message ?? "This slip could not be printed."}</span>;
  // The countdown appears once the slip is ready, and Print now spins until the print is queued.
  if (!call.interaction) return null;
  return (
    <SlipCountdown
      countsDown={countsDown}
      disabled={disabled}
      printing={chosenOption === "approve"}
      onPrint={() => onDecide("approve")}
      onStop={() => onDecide("deny")}
    />
  );
}
