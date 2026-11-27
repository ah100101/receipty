"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { MessageScroller } from "@shadcn/react/message-scroller";
import { ArrowDown, ArrowUp, ChevronRight, Printer as PrinterIcon, X } from "lucide-react";
import { Message, MessageContent } from "@/components/ui/message";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace";
import { respondToAgentMessage } from "@/lib/prototype/agent-chat";
import { ApprovalCard } from "./approval";
import { ComposerMenu } from "./composer-menu";
import { MonthlyAllowance } from "./monthly-allowance";
import { DeliveryStatus } from "./delivery";
import { PrintCountdown } from "./countdown";
import { Unavailable } from "./common";
import { PrinterPageHeader } from "./shell-parts";
import { PROTOTYPE_NOW, hour, monthlyAllowanceCents, type Printer } from "@/lib/prototype/fixtures";
import { hasGroupAccess, type ChatTurn } from "@/lib/prototype/data";
import { messageDocument } from "@/lib/prototype/print-document";
import { ReviewLink, updateReview } from "./review";
import { submitSlip, useDestination } from "./destination";
import { Slip } from "./slip";
export function EveHeader({ printerId }: { printerId: string }) {
  const { allowed, printer, owned, scenario } = useDestination({ printerId });
  if (!allowed || !printer)
    return <Unavailable home={owned[0] && "/printers/" + owned[0].id + "/console"} />;
  return (
    <PrinterPageHeader
      printer={printer}
      section="chat"
      action={
        <MonthlyAllowance
          usedCents={
            scenario === "budget"
              ? monthlyAllowanceCents
              : scenario === "empty"
                ? 0
                : (printer.monthlyUsageCents ?? 0)
          }
        />
      }
    />
  );
}
export function EveChat({ printerId }: { printerId: string }) {
  const { allowed, viewer, scenario, printer } = useDestination({ printerId });
  if (!allowed || !printer) return null;
  return <Thread key={[viewer, printerId, scenario].join("/")} printer={printer} />;
}

const wideWorkspace = "(min-width: 1024px)";
function subscribeToWidth(notify: () => void) {
  const query = window.matchMedia(wideWorkspace);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}
function Thread({ printer }: { printer: Printer }) {
  const printerId = printer.id;
  const { data, viewer, scenario, name, owned, base } = useDestination({ printerId });
  const account = (data.freshAccounts.includes(viewer) ? "new/" : "") + viewer;
  const key = account + "/" + printerId;
  const turns = data.chats[key] ?? [];
  const sharedRequests = Object.values(data.approvals).filter(
    (approval) =>
      approval.printerId === printerId && approval.owner !== viewer && !approval.outcome,
  );
  const ownMedia = data.feed.filter(
    (entry) =>
      entry.privateAccount === account &&
      entry.document.printerId === printerId &&
      entry.document.elements.some((element) => element.type === "photo"),
  );
  const [prompt, setPrompt] = useState("");
  const [runningCalls, setRunningCalls] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string>();
  const selectedTrigger = useRef<HTMLButtonElement>(null);
  const wide = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(wideWorkspace).matches,
    () => false,
  );
  const callId = (turn: ChatTurn, index: number) =>
    turn.toolCallId ?? turn.approvalId ?? String(index);
  const selected = turns.find((turn, index) => callId(turn, index) === selectedId);
  const selectedApproval = selected?.approvalId ? data.approvals[selected.approvalId] : undefined;
  const selectedDocument = selectedApproval?.document ?? selected?.document;
  const empty = !turns.length && !ownMedia.length && !sharedRequests.length;

  function ask(value = prompt) {
    const text = value.trim();
    if (!text) return;
    const reply =
      scenario === "budget"
        ? {
            kind: "print" as const,
            document: messageDocument("From " + name, "To " + printer.name, printerId, text),
          }
        : respondToAgentMessage(text, {
            printer,
            printers: data.printers,
            groups: data.groups.filter(
              (group) => group.printerIds.includes(printerId) && hasGroupAccess(group, owned),
            ),
            viewer,
            name,
            turns,
          });
    const id = crypto.randomUUID();
    const approval =
      reply.kind === "share"
        ? {
            id,
            owner: viewer,
            printerId,
            groupId: reply.group.id,
            personId: reply.personId,
            destinations: reply.destinations,
            document: reply.document,
            deadline: PROTOTYPE_NOW + hour,
          }
        : undefined;
    const answer: ChatTurn =
      reply.kind === "message"
        ? { role: "assistant", text: reply.text }
        : reply.kind === "share"
          ? { role: "assistant", text: "", approvalId: id }
          : { role: "assistant", text: "", toolCallId: id, document: reply.document };
    updateReview((state) => ({
      ...state,
      approvals: approval ? { ...state.approvals, [id]: approval } : state.approvals,
      chats: {
        ...state.chats,
        [key]: [...(state.chats[key] ?? []), { role: "user", text }, answer],
      },
    }));
    setPrompt("");
    if (reply.kind !== "message") setSelectedId(id);
    if (reply.kind === "print") setRunningCalls((ids) => [...ids, id]);
  }

  function finishPrint(turn: ChatTurn, id: string, print: boolean) {
    if (!turn.document) throw new Error("A print tool call needs a slip.");
    if (print) {
      const jobId = submitSlip({
        id: "send-" + (turn.toolCallId ?? key + "/" + id),
        document: turn.document,
        destinations: [printerId],
        viewer,
        scenario,
        privateOwner: viewer,
      });
      updateReview((state) => ({
        ...state,
        chats: {
          ...state.chats,
          [key]: state.chats[key].map((item, index) =>
            callId(item, index) === id ? { ...item, jobId } : item,
          ),
        },
      }));
    }
    setRunningCalls((ids) => ids.filter((running) => running !== id));
  }

  function preview() {
    if (!selectedDocument || !selected || !selectedId) return null;
    return (
      <>
        <Slip document={selectedDocument} printer={printer} />
        {!selectedApproval && !selected.jobId && !runningCalls.includes(selectedId) && (
          <Button variant="outline" onClick={() => setRunningCalls((ids) => [...ids, selectedId])}>
            <PrinterIcon aria-hidden="true" />
            Print draft
          </Button>
        )}
      </>
    );
  }

  return (
    <div className="agent-workspace" data-preview={Boolean(wide && selectedDocument)}>
      <MessageScroller.Provider autoScroll defaultScrollPosition="end">
        <MessageScroller.Root className="agent-transcript">
          <MessageScroller.Viewport
            className="agent-viewport"
            aria-label="Private conversation"
            tabIndex={0}
          >
            <MessageScroller.Content className="agent-messages">
              {empty && (
                <div className="agent-empty">
                  <p>
                    {scenario === "budget"
                      ? "Your allowance is used up. You can still print your words."
                      : "What’s on your mind?"}
                  </p>
                  {scenario !== "budget" && (
                    <div className="agent-starters">
                      <Button variant="ghost" onClick={() => ask("Help me draft a note")}>
                        Draft a note
                      </Button>
                      <Button variant="ghost" onClick={() => ask("Suggest a quick lunch")}>
                        Suggest a quick lunch
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {sharedRequests.map((approval) => (
                <ReviewLink
                  className="shared-request"
                  key={approval.id}
                  href={base + "/approvals/" + approval.id}
                >
                  <span>{approval.document.title}</span>
                  <span className="text-link">Review slip</span>
                </ReviewLink>
              ))}
              {turns.map((turn, index) => {
                const id = callId(turn, index);
                const approval = turn.approvalId ? data.approvals[turn.approvalId] : undefined;
                const paper = approval?.document ?? turn.document;
                const running = runningCalls.includes(id);
                const delivery = turn.jobId
                  ? data.feed.find((entry) => entry.id === turn.jobId)?.deliveries[0]
                  : undefined;
                return (
                  <MessageScroller.Item key={index} messageId={String(index)}>
                    <Message align={turn.role === "user" ? "end" : "start"}>
                      <MessageContent>
                        <span className="sr-only">
                          {turn.role === "user" ? name : printer.name}
                        </span>
                        {turn.role === "user" ? (
                          <Bubble align="end" variant="muted">
                            <BubbleContent>{turn.text}</BubbleContent>
                          </Bubble>
                        ) : (
                          !paper && <p className="agent-answer">{turn.text}</p>
                        )}
                        {paper && (
                          <Trace className="print-tool">
                            <button
                              type="button"
                              aria-expanded={selectedId === id}
                              aria-controls={selectedId === id ? "agent-slip-preview" : undefined}
                              ref={selectedId === id ? selectedTrigger : undefined}
                              onClick={() => setSelectedId(selectedId === id ? undefined : id)}
                            >
                              <TraceLine>
                                <TraceIcon>
                                  <PrinterIcon />
                                </TraceIcon>
                                <TraceTitle>{approval ? "Send a slip" : "Print a slip"}</TraceTitle>
                                <ChevronRight className="tool-chevron" aria-hidden="true" />
                              </TraceLine>
                            </button>
                            {approval ? (
                              <ApprovalCard approval={approval} showPaper={false} />
                            ) : running ? (
                              <PrintCountdown
                                document={paper}
                                destinations={[printer]}
                                summary="1 slip"
                                showPaper={false}
                                onPrint={() => finishPrint(turn, id, true)}
                                onStop={() => finishPrint(turn, id, false)}
                              />
                            ) : delivery ? (
                              <DeliveryStatus delivery={delivery} />
                            ) : (
                              <span className="text-meta">
                                {turn.jobId ? "Sent to the print queue." : "Print stopped"}
                              </span>
                            )}
                            {!wide && selectedId === id && (
                              <div id="agent-slip-preview" className="agent-inline-preview">
                                {preview()}
                              </div>
                            )}
                          </Trace>
                        )}
                      </MessageContent>
                    </Message>
                  </MessageScroller.Item>
                );
              })}
              {ownMedia.map((entry) => (
                <Slip key={entry.id} document={entry.document} />
              ))}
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
          ask();
        }}
      >
        <InputGroup className="agent-input">
          <InputGroupTextarea
            rows={1}
            aria-label={"Message " + printer.name}
            name="prompt"
            value={prompt}
            placeholder={scenario === "budget" ? "Write a slip…" : "Message " + printer.name + "…"}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="agent-input-actions">
            <ComposerMenu base={base} />
            <Button
              size="icon"
              type="submit"
              aria-label={scenario === "budget" ? "Print my words" : "Send"}
              disabled={!prompt.trim()}
            >
              {scenario === "budget" ? <PrinterIcon /> : <ArrowUp />}
            </Button>
          </div>
        </InputGroup>
      </form>
      {wide && selectedDocument && (
        <aside id="agent-slip-preview" className="agent-preview" aria-label="Slip preview">
          <header>
            <h2>Slip preview</h2>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Close slip preview"
              onClick={() => {
                selectedTrigger.current?.focus();
                setSelectedId(undefined);
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </header>
          {preview()}
        </aside>
      )}
    </div>
  );
}
