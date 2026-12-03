"use client";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useEveAgent } from "eve/react";
import { SessionNotActiveError, TurnFailedError, type EveMessagePart } from "eve/client";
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
  printOwnWordsAction,
  restartAgentThreadAction,
} from "@/lib/agent/actions";
import type { MessageAudience } from "@/lib/household/message-audience";
import { SlipCountdown } from "./slip-countdown";
import { useOperation } from "./use-operation";
import type { Delivery } from "@/lib/print/delivery";
import { DeliveryWords } from "./delivery-words";
import { TextPlaceholder } from "./placeholders";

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
  const promptField = useRef<HTMLTextAreaElement>(null);
  const [failure, setFailure] = useState("");
  const [startingNewChat, startNewChatTransition] = useTransition();
  const [printingOwnWords, startOwnWordsPrint] = useTransition();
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
      agent.send(text).catch((error: unknown) => giveBack(error instanceof Error ? error.message : "Could not send. Try again."));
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

  /** Answers a tool call that waits for the person: a print's countdown, or a draft for other people. */
  async function decide(call: ToolPart, optionId: "approve" | "deny") {
    if (!call.interaction) throw new Error("This slip is no longer waiting for an answer.");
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

  const empty = !resuming && !agent.messages.length && !ownWordsPrints.length;
  const preview = selectedDocument !== undefined && (
    <SlipPreview key={selectedCallId} printerId={printerId} document={selectedDocument} />
  );

  return (
    <>
    <PageHeader
      icon={<PrinterTile printer={printer} size={40} />}
      title={<span className="font-printer" translate="no">{printerName}</span>}
      action={
        <>
          <MonthlyAllowance allowanceUsd={allowance.allowanceUsd} spentUsd={allowance.spentUsd} renewsAt={allowance.renewsAt} />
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
                      <Button variant="ghost" onClick={() => send("Help me draft a note")}>
                        Draft a note
                      </Button>
                      <Button variant="ghost" onClick={() => send("Suggest a quick lunch")}>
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
                  <p className="error">{agent.error.message}</p>
                  {/* A failed turn leaves the conversation usable. Anything else means this session is gone. */}
                  {!TurnFailedError.is(agent.error) && (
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

// eve checks each tool's input against the tool's schema, and the outputs come from this app's tools.
// These read both back and fail at once if a tool changes shape, rather than somewhere far from the cause.
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The document a print call carries, once its input has arrived whole. The server checks it again to draw it. */
function slipDocument(call: ToolPart): unknown {
  if (call.state === "streaming" || call.input === undefined) return undefined;
  if (!isRecord(call.input) || !("document" in call.input)) throw new Error("A print_on_my_printer call has no document.");
  return call.input.document;
}

/** The job a finished print call queued. */
function printJobId(call: ToolPart): string {
  if (!isRecord(call.output) || typeof call.output.id !== "string")
    throw new Error("A print_on_my_printer call finished without a print job.");
  return call.output.id;
}

function activityLabel(call: ToolPart): string {
  if (call.name === "file__save_memory") return "Saved to memory";
  if (call.name === "file__remove_memory") return "Removed from memory";
  if (call.name === "web_search") return call.state === "completed" ? "Searched the web" : "Searching the web";
  if (call.name === "web_fetch") {
    const page = isRecord(call.input) && typeof call.input.url === "string" ? URL.parse(call.input.url) : null;
    const site = page ? page.hostname.replace(/^www\./, "") : "a page";
    return (call.state === "completed" ? "Read " : "Reading ") + site;
  }
  if (call.name === "preview_document") {
    if (call.state !== "completed") return "Checking a slip";
    if (!isRecord(call.output) || typeof call.output.lengthMillimeters !== "number")
      throw new Error("A preview_document call finished without a slip length.");
    return `Checked a slip · ${call.output.lengthMillimeters} mm long`;
  }
  return call.label;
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
  printerId,
  disabled,
  onDecide,
}: {
  call: ToolPart;
  printerId: string;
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
    let current = true;
    describeGroupMessageAction(printerId, groupId, JSON.parse(audienceKey) as MessageAudience)
      .then((described) => {
        if (current) setDestination(described);
      })
      .catch((error: unknown) => {
        if (!current) return;
        setDestination(null);
        setDestinationFailure(error instanceof Error ? error.message : "Where this slip goes could not be checked. Reload to try again.");
      });
    return () => {
      current = false;
    };
  }, [printerId, groupId, audienceKey]);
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
  if (call.state === "completed") return <PrintJobStatus printerId={printerId} printJobId={printJobId(call)} />;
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

const checksPerJob = 60;

/** A job's delivery, or why it cannot be followed: the person signed out, or none of their printers has it. */
type DeliveryCheck = { delivery: Delivery } | { problem: string };

/** Asks GET /api/printers/[printerId]/print-jobs/[printJobId]/delivery where a job has got to. */
async function checkDelivery(printerId: string, printJobId: string, signal: AbortSignal): Promise<DeliveryCheck> {
  const response = await fetch(`/api/printers/${printerId}/print-jobs/${printJobId}/delivery`, { signal });
  if (response.status === 401 || response.status === 404) {
    const problem: unknown = await response.json();
    if (isRecord(problem) && typeof problem.detail === "string") return { problem: problem.detail };
  }
  if (!response.ok) throw new Error("This slip could not be checked. Reload the page to try again.");
  const answer: unknown = await response.json();
  if (!isRecord(answer)) throw new Error("The delivery route answered with something other than an object.");
  switch (answer.state) {
    case "printed":
      if (typeof answer.printedAt !== "string") break;
      return { delivery: { state: "printed", printedAt: new Date(answer.printedAt) } };
    case "napping":
      if (typeof answer.quietEndsAt !== "string") break;
      return { delivery: { state: "napping", quietEndsAt: new Date(answer.quietEndsAt) } };
    case "canceled":
    case "expired":
    case "offline":
    case "waiting":
      return { delivery: { state: answer.state } };
  }
  throw new Error(`The delivery route answered an unknown state: ${JSON.stringify(answer)}.`);
}

/**
 * Follows a job, in the delivery words the feed uses, until the printer has taken it or two minutes
 * pass. The first check runs at once, since a resumed chat shows jobs that may have printed long ago,
 * and its answer shows without a fade.
 */
function PrintJobStatus({ printerId, printJobId }: { printerId: string; printJobId: string }) {
  const [latest, setLatest] = useState<DeliveryCheck>();
  const [failure, setFailure] = useState("");
  const [checksLeft, setChecksLeft] = useState(checksPerJob);
  const unsettled =
    latest === undefined ||
    ("delivery" in latest && (latest.delivery.state === "waiting" || latest.delivery.state === "offline"));
  useEffect(() => {
    if (!unsettled || !checksLeft || failure) return;
    const request = new AbortController();
    const timer = window.setTimeout(
      () => {
        checkDelivery(printerId, printJobId, request.signal)
          .then((answer) => {
            setLatest(answer);
            setChecksLeft(checksLeft - 1);
          })
          .catch((error: unknown) => {
            if (request.signal.aborted) return;
            setFailure(error instanceof Error ? error.message : "This slip could not be checked.");
          });
      },
      checksLeft === checksPerJob ? 0 : 2000,
    );
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [printerId, printJobId, unsettled, checksLeft, failure]);
  if (failure) return <span className="error">{failure}</span>;
  return (
    <span className="text-meta">
      {latest === undefined ? (
        <TextPlaceholder width="8em" />
      ) : "problem" in latest ? (
        latest.problem
      ) : (
        <DeliveryWords delivery={latest.delivery} />
      )}
    </span>
  );
}

/** The slip exactly as the printer will print it. */
function SlipPreview({ printerId, document }: { printerId: string; document: unknown }) {
  const [slip, setSlip] = useState<{ pngDataUrl?: string; problem?: string }>({});
  const serialized = JSON.stringify(document);
  useEffect(() => {
    let current = true;
    previewSlipAction(printerId, JSON.parse(serialized))
      .then((result) => {
        if (current) setSlip(result.outcome === "rendered" ? { pngDataUrl: result.pngDataUrl } : { problem: result.reason });
      })
      .catch((error: unknown) => {
        if (current) setSlip({ problem: error instanceof Error ? error.message : "This slip could not be drawn. Try again." });
      });
    return () => {
      current = false;
    };
  }, [printerId, serialized]);
  if (slip.problem) return <p className="error">{slip.problem}</p>;
  if (!slip.pngDataUrl) return <span className="placeholder slip-raster-placeholder" />;
  return (
    <div className="slip slip-raster">
      <img src={slip.pngDataUrl} alt="Slip preview" />
    </div>
  );
}
