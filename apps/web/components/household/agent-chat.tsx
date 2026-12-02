"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useEveAgent } from "eve/react";
import { ClientError, TurnFailedError, type EveMessagePart } from "eve/client";
import { MessageScroller } from "@shadcn/react/message-scroller";
import { ArrowDown, ArrowUp, ChevronRight, NotebookPen, Printer as PrinterIcon, Send, SquarePen, X } from "lucide-react";
import { PrinterTile } from "./identity";
import { ComposerMenu } from "./composer-menu";
import { MonthlyAllowance } from "./monthly-allowance";
import { PageHeader } from "./page-frame";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { Message, MessageContent } from "@/components/ui/message";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import {
  agentAccessTokenAction,
  describeGroupMessageAction,
  previewSlipAction,
  printJobDeliveryAction,
  printOwnWordsAction,
  restartAgentThreadAction,
} from "@/lib/agent/actions";
import type { MessageAudience } from "@/lib/household/message-limits";
import { SlipCountdown } from "./slip-countdown";
import type { Delivery } from "@/lib/print/delivery";
import { DeliveryWords } from "./delivery-words";

type ToolPart = Extract<EveMessagePart, { type: "tool" }>;

const wideWorkspace = "(min-width: 1024px)";
function subscribeToWidth(notify: () => void) {
  const query = window.matchMedia(wideWorkspace);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

export type AgentChatAllowance = { allowanceUsd: number; spentUsd: number; renewsAt: string; exhausted: boolean };

/** The person's private chat with one printer. A new key starts a fresh hook when the chat is replaced. */
export function AgentChat({
  printerId,
  printer,
  eveSessionId,
  allowance,
}: {
  printerId: string;
  printer: { name: string; icon: string; color: string };
  eveSessionId: string;
  allowance: AgentChatAllowance;
}) {
  const [sessionId, setSessionId] = useState(eveSessionId);
  return (
    <Thread
      key={sessionId}
      printerId={printerId}
      printer={printer}
      sessionId={sessionId}
      allowance={allowance}
      onStartOver={async () => {
        const replacement = await restartAgentThreadAction(printerId);
        if (!replacement) throw new Error("Sign in again to start a new chat.");
        setSessionId(replacement);
      }}
    />
  );
}

function Thread({
  printerId,
  printer,
  sessionId,
  allowance,
  onStartOver,
}: {
  printerId: string;
  printer: { name: string; icon: string; color: string };
  sessionId: string;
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
        const token = await agentAccessTokenAction(printerId);
        if (!token) throw new Error("Sign in again to keep chatting.");
        accessToken.current = { token, refreshAfter: Date.now() + 8 * 60_000 };
      }
      return accessToken.current.token;
    },
  }));
  const agent = useEveAgent({ initialSession: { sessionId, streamIndex: 0 }, resume: true, auth });
  const resuming = agent.status === "resuming";

  const [prompt, setPrompt] = useState("");
  const [notice, setNotice] = useState("");
  const [ownWordsPrints, setOwnWordsPrints] = useState<{ words: string; printJobId: string }[]>([]);
  const [selectedCallId, setSelectedCallId] = useState<string>();
  const selectedTrigger = useRef<HTMLButtonElement>(null);
  const wide = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(wideWorkspace).matches,
    () => false,
  );

  const printCalls = agent.messages.flatMap((message) =>
    message.parts.filter((part): part is ToolPart => part.type === "tool" && part.name === "print_on_my_printer"),
  );
  // What the conversation already held when this page opened. A print that was waiting then is not
  // counted down, because the person may be coming back to it days later. They decide it by hand.
  const [atOpen, setAtOpen] = useState<{ printCallIds: ReadonlySet<string>; waitingCallIds: ReadonlySet<string> } | null>(null);
  if (!resuming && atOpen === null)
    setAtOpen({
      printCallIds: new Set(printCalls.map((call) => call.callId)),
      waitingCallIds: new Set(printCalls.filter((call) => call.interaction?.status === "open").map((call) => call.callId)),
    });
  // Open the preview for each new slip as it arrives.
  const newestPrintCallId = printCalls.at(-1)?.callId;
  const [previewOpenedFor, setPreviewOpenedFor] = useState<string>();
  if (atOpen && newestPrintCallId && newestPrintCallId !== previewOpenedFor && !atOpen.printCallIds.has(newestPrintCallId)) {
    setPreviewOpenedFor(newestPrintCallId);
    setSelectedCallId(newestPrintCallId);
  }
  const selectedCall = printCalls.find((call) => call.callId === selectedCallId);
  const selectedDocument = selectedCall && slipDocument(selectedCall);

  function submit() {
    const text = prompt.trim();
    if (!text || resuming) return;
    setNotice("");
    setPrompt("");
    if (!allowanceExhausted) {
      agent.send(text).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not send. Try again."));
      return;
    }
    printOwnWordsAction(printerId, text, crypto.randomUUID()).then((result) => {
      if (result.outcome === "refused") {
        setNotice(result.reason);
        setPrompt(text);
      } else setOwnWordsPrints((prints) => [...prints, { words: text, printJobId: result.printJobId }]);
    });
  }

  /** Answers a tool call that waits for the person: a print's countdown, or a draft for other people. */
  function decide(call: ToolPart, optionId: "approve" | "deny") {
    if (!call.interaction) return;
    agent
      .respond([{ interactionId: call.interaction.interactionId, optionId }])
      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not answer. Try again."));
  }

  /** Ends this conversation, which lets eve delete its transcript, and opens an empty one. Memory is kept. */
  async function startNewChat() {
    setNotice("");
    try {
      await agent.end();
    } catch (error) {
      // eve has already ended a session that sat idle for 30 days. Starting over is still right.
      if (!ClientError.is(error)) throw error;
    }
    await onStartOver();
  }
  const reportFailure = (error: unknown) => setNotice(error instanceof Error ? error.message : "Something went wrong. Try again.");

  const empty = !resuming && !agent.messages.length && !ownWordsPrints.length;
  const preview = selectedDocument !== undefined && <SlipPreview printerId={printerId} document={selectedDocument} />;

  return (
    <>
    <PageHeader
      icon={<PrinterTile printer={printer} size={40} />}
      title={<span className="font-printer">{printerName}</span>}
      action={
        <>
          <MonthlyAllowance allowanceUsd={allowance.allowanceUsd} spentUsd={allowance.spentUsd} renewsAt={allowance.renewsAt} />
          <Button
            variant="ghost"
            size="icon"
            aria-label="New chat"
            title="New chat"
            disabled={resuming || empty}
            onClick={() => startNewChat().catch(reportFailure)}
          >
            <SquarePen aria-hidden="true" />
          </Button>
        </>
      }
    />
    <div className="agent-workspace" data-preview={Boolean(wide && preview)}>
      <MessageScroller.Provider autoScroll defaultScrollPosition="end">
        <MessageScroller.Root className="agent-transcript">
          <MessageScroller.Viewport className="agent-viewport" aria-label="Private conversation" tabIndex={0}>
            <MessageScroller.Content className="agent-messages" aria-busy={resuming}>
              {empty && (
                <div className="agent-empty">
                  <p>
                    {allowanceExhausted
                      ? "Your allowance is used up. You can still print your words."
                      : "What’s on your mind?"}
                  </p>
                  {!allowanceExhausted && (
                    <div className="agent-starters">
                      <Button variant="ghost" onClick={() => setPrompt("Help me draft a note")}>
                        Draft a note
                      </Button>
                      <Button variant="ghost" onClick={() => setPrompt("Suggest a quick lunch")}>
                        Suggest a quick lunch
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {agent.messages.map((message) => (
                <MessageScroller.Item key={message.id} messageId={message.id}>
                  <Message align={message.role === "user" ? "end" : "start"}>
                    <MessageContent>
                      <span className="sr-only">{message.role === "user" ? "You" : printerName}</span>
                      {message.parts.map((part, index) => {
                        if (part.type === "text")
                          return message.role === "user" ? (
                            <Bubble key={part.id ?? index} align="end" variant="muted">
                              <BubbleContent>{part.text}</BubbleContent>
                            </Bubble>
                          ) : (
                            <p key={part.id ?? index} className="agent-answer">
                              {part.text}
                            </p>
                          );
                        if (part.type !== "tool" || part.hidden) return null;
                        if (part.name === "send_group_message")
                          return (
                            <GroupMessageCall
                              key={part.callId}
                              call={part}
                              printerId={printerId}
                              disabled={resuming}
                              onDecide={(optionId) => decide(part, optionId)}
                            />
                          );
                        if (part.name !== "print_on_my_printer")
                          return (
                            <Trace key={part.callId}>
                              <TraceLine>
                                <TraceIcon>
                                  <NotebookPen />
                                </TraceIcon>
                                <TraceTitle>{activityLabel(part)}</TraceTitle>
                              </TraceLine>
                            </Trace>
                          );
                        const selected = selectedCallId === part.callId;
                        return (
                          <Trace key={part.callId} className="print-tool">
                            <button
                              type="button"
                              aria-expanded={selected}
                              aria-controls={selected ? "agent-slip-preview" : undefined}
                              ref={selected ? selectedTrigger : undefined}
                              onClick={() => setSelectedCallId(selected ? undefined : part.callId)}
                            >
                              <TraceLine>
                                <TraceIcon>
                                  <PrinterIcon />
                                </TraceIcon>
                                <TraceTitle>Print a slip</TraceTitle>
                                <ChevronRight className="tool-chevron" aria-hidden="true" />
                              </TraceLine>
                            </button>
                            <PrintCallStatus
                              call={part}
                              printerId={printerId}
                              countsDown={!atOpen?.waitingCallIds.has(part.callId)}
                              disabled={resuming}
                              onDecide={(optionId) => decide(part, optionId)}
                            />
                            {!wide && selected && (
                              <div id="agent-slip-preview" className="agent-inline-preview">
                                {preview}
                              </div>
                            )}
                          </Trace>
                        );
                      })}
                    </MessageContent>
                  </Message>
                </MessageScroller.Item>
              ))}
              {ownWordsPrints.map((print) => (
                <MessageScroller.Item key={print.printJobId} messageId={print.printJobId}>
                  <Message align="end">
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
                  <p>{agent.error.message}</p>
                  {/* A failed turn leaves the conversation usable. Anything else means this session is gone. */}
                  {!TurnFailedError.is(agent.error) && (
                    <div className="actions">
                      <Button variant="outline" onClick={() => startNewChat().catch(reportFailure)}>
                        Start a new chat
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {notice && (
                <p className="text-meta" role="alert">
                  {notice}
                </p>
              )}
            </MessageScroller.Content>
          </MessageScroller.Viewport>
          <MessageScroller.Button
            className="agent-scroll-end"
            direction="end"
            behavior="instant"
            aria-label="Scroll to latest message"
            render={<Button size="icon" variant="outline" />}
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
              disabled={!prompt.trim() || resuming}
            >
              {allowanceExhausted ? <PrinterIcon /> : <ArrowUp />}
            </Button>
          </div>
        </InputGroup>
      </form>
      {wide && preview && (
        <aside id="agent-slip-preview" className="agent-preview" aria-label="Slip preview">
          <header>
            <h2>Slip preview</h2>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Close slip preview"
              onClick={() => {
                selectedTrigger.current?.focus();
                setSelectedCallId(undefined);
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </header>
          {preview}
        </aside>
      )}
    </div>
    </>
  );
}

/** The document a print call carries, once its input has arrived whole. */
function slipDocument(call: ToolPart): unknown {
  return call.state === "streaming" ? undefined : (call.input as { document?: unknown } | undefined)?.document;
}

function activityLabel(call: ToolPart): string {
  if (call.name === "file__save_memory") return "Saved to memory";
  if (call.name === "file__remove_memory") return "Removed from memory";
  if (call.name === "preview_document") {
    const slip = call.output as { lengthMillimeters?: number } | undefined;
    return slip?.lengthMillimeters ? `Checked a slip · ${slip.lengthMillimeters} mm long` : "Checking a slip";
  }
  return call.label;
}

type GroupMessageDraft = { groupId: string; text: string; audience: MessageAudience };

/**
 * Eve's draft of a slip for other people. Nothing is sent until the person presses the button here.
 * It shows the exact words and where they go, read again from the app when the card opens.
 */
function GroupMessageCall({
  call,
  printerId,
  disabled,
  onDecide,
}: {
  call: ToolPart;
  printerId: string;
  disabled: boolean;
  onDecide: (optionId: "approve" | "deny") => void;
}) {
  const draft = call.state === "streaming" ? undefined : (call.input as GroupMessageDraft | undefined);
  const waiting = call.interaction?.status === "open" && !call.interaction.answer;
  // undefined while it loads, null when the draft can no longer go there.
  const [destination, setDestination] = useState<{ groupName: string; audienceLabel: string; printerCount: number } | null>();
  const draftKey = draft && JSON.stringify([draft.groupId, draft.audience]);
  useEffect(() => {
    if (!draftKey) return;
    let current = true;
    const [groupId, audience] = JSON.parse(draftKey) as [string, MessageAudience];
    describeGroupMessageAction(printerId, groupId, audience).then((described) => {
      if (current) setDestination(described);
    });
    return () => {
      current = false;
    };
  }, [printerId, draftKey]);
  const printers = destination ? `${destination.printerCount} ${destination.printerCount === 1 ? "printer" : "printers"}` : "";
  return (
    <Trace className="group-message-tool">
      <TraceLine>
        <TraceIcon>
          <Send />
        </TraceIcon>
        <TraceTitle>{destination ? `Slip for ${destination.groupName}` : "Slip for a group"}</TraceTitle>
      </TraceLine>
      {draft && (
        <article className="slip" data-draft={waiting}>
          {destination && <p className="paper-caption">To {destination.audienceLabel}</p>}
          <hr />
          <p className="paper-text">{draft.text}</p>
        </article>
      )}
      {waiting ? (
        destination === null ? (
          <div className="stack compact">
            <p className="text-meta" role="alert">
              This slip can no longer go there.
            </p>
            <Button variant="ghost" disabled={disabled} onClick={() => onDecide("deny")}>
              Don&apos;t send
            </Button>
          </div>
        ) : (
          <div className="actions">
            <Button disabled={disabled || !destination} onClick={() => onDecide("approve")}>
              {destination ? `Print to ${printers}` : "Checking where it goes…"}
            </Button>
            <Button variant="ghost" disabled={disabled} onClick={() => onDecide("deny")}>
              Don&apos;t send
            </Button>
          </div>
        )
      ) : call.state === "completed" ? (
        <span className="text-meta">Sent{destination ? ` to ${printers} in ${destination.groupName}` : ""}</span>
      ) : call.state === "rejected" || call.state === "cancelled" ? (
        <span className="text-meta">Not sent</span>
      ) : call.state === "failed" ? (
        <span className="text-meta" role="alert">
          {call.error?.message ?? "This slip could not be sent."}
        </span>
      ) : (
        <span className="text-meta">Sending…</span>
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
  onDecide: (optionId: "approve" | "deny") => void;
}) {
  if (call.interaction?.status === "open" && !call.interaction.answer)
    return <SlipCountdown countsDown={countsDown} disabled={disabled} onPrint={() => onDecide("approve")} onStop={() => onDecide("deny")} />;
  if (call.state === "completed") {
    const printJob = call.output as { id: string };
    return <PrintJobStatus printerId={printerId} printJobId={printJob.id} />;
  }
  if (call.state === "rejected" || call.state === "cancelled") return <span className="text-meta">Print stopped</span>;
  if (call.state === "failed")
    return (
      <span className="text-meta" role="alert">
        {call.error?.message ?? "This slip could not be printed."}
      </span>
    );
  return <span className="text-meta">Sending to the print queue…</span>;
}

const checksPerJob = 60;

/**
 * Follows a job, in the delivery words the feed uses, until the printer has taken it or two minutes
 * pass. The first check runs at once, since a resumed chat shows jobs that may have printed long ago.
 */
function PrintJobStatus({ printerId, printJobId }: { printerId: string; printJobId: string }) {
  const [delivery, setDelivery] = useState<Delivery>({ state: "waiting" });
  const [checksLeft, setChecksLeft] = useState(checksPerJob);
  const unsettled = delivery.state === "waiting" || delivery.state === "offline";
  useEffect(() => {
    if (!unsettled || !checksLeft) return;
    const timer = window.setTimeout(
      async () => {
        const latest = await printJobDeliveryAction(printerId, printJobId);
        if (latest) setDelivery(latest);
        setChecksLeft(checksLeft - 1);
      },
      checksLeft === checksPerJob ? 0 : 2000,
    );
    return () => window.clearTimeout(timer);
  }, [printerId, printJobId, unsettled, checksLeft]);
  return (
    <span className="text-meta">
      <DeliveryWords delivery={delivery} />
    </span>
  );
}

/** The slip exactly as the printer will print it. */
function SlipPreview({ printerId, document }: { printerId: string; document: unknown }) {
  const [slip, setSlip] = useState<{ pngDataUrl?: string; problem?: string }>({});
  const serialized = JSON.stringify(document);
  useEffect(() => {
    let current = true;
    previewSlipAction(printerId, JSON.parse(serialized)).then((result) => {
      if (!current) return;
      setSlip(result.outcome === "rendered" ? { pngDataUrl: result.pngDataUrl } : { problem: result.reason });
    });
    return () => {
      current = false;
    };
  }, [printerId, serialized]);
  if (slip.problem) return <p className="text-meta">{slip.problem}</p>;
  if (!slip.pngDataUrl) return <p className="text-meta">Drawing the slip…</p>;
  return (
    <div className="slip slip-raster">
      <img src={slip.pngDataUrl} alt="Slip preview" />
    </div>
  );
}
