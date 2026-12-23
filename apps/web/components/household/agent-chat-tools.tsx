"use client";
import { useEffect, useState } from "react";
import type { EveToolPart } from "eve/client";
import { APPROVE_OPTION_ID, DENY_OPTION_ID } from "eve/events";
import {
  CalendarClock,
  FileText,
  Globe,
  NotebookPen,
  Printer as PrinterIcon,
  Send,
  Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import type { MessageAudience } from "@receipty/shared/message-audience";
import { defaultReplyWindowHours, replyWindowHours } from "@receipty/shared/message-limits";
import { useOperation } from "./use-operation";
import { isRecord, PrintJobStatus, SlipPreview } from "./chat-slips";
import { TextPlaceholder } from "./placeholders";

type ApprovalOptionId = typeof APPROVE_OPTION_ID | typeof DENY_OPTION_ID;

function isPrintSlipTool(name: string): boolean {
  return name === "print_on_my_printer";
}

function isTerminalError(state: EveToolPart["state"]): boolean {
  return state === "failed" || state === "cancelled" || state === "rejected";
}

function parseHostname(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function activityIcon(name: string) {
  if (name === "web_search" || name === "web_fetch") return <Globe />;
  if (name.startsWith("schedule__tasks__")) return <CalendarClock />;
  if (
    name === "preview_document" ||
    name === "save_slip_image" ||
    name === "list_print_jobs" ||
    name === "get_print_job" ||
    name === "get_printer_status" ||
    name === "cancel_print_job"
  )
    return <PrinterIcon />;
  if (name === "bash") return <Terminal />;
  if (name === "read_file" || name === "write_file" || name === "edit_file" || name === "glob" || name === "grep")
    return <FileText />;
  return <NotebookPen />;
}

/** The document a print call carries, preferring the resolved output document (with uploaded mediaIds) once completed. */
function slipDocument(call: EveToolPart): unknown {
  if (call.state === "completed" && isRecord(call.output) && "document" in call.output) {
    return call.output.document;
  }
  if (call.state === "streaming" || call.input === undefined) return undefined;
  if (!isRecord(call.input) || !("document" in call.input)) return undefined;
  return call.input.document;
}

/** The job a finished print call queued, or null if the output had an unexpected shape. */
function printJobId(call: EveToolPart): string | null {
  if (!isRecord(call.output) || typeof call.output.id !== "string") return null;
  return call.output.id;
}

function phaseLabel(state: EveToolPart["state"], labels: { running: string; completed: string; failed: string }): string {
  if (state === "completed") return labels.completed;
  if (isTerminalError(state)) return labels.failed;
  return labels.running;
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
} as const;

/** Error-state copy for print tools whose running/completed labels come from Eve's tool definitions. */
const failedPrintToolLabel: Readonly<Record<string, string>> = {
  preview_document: "Could not check a receipt",
  save_slip_image: "Could not save a receipt image",
  list_print_jobs: "Could not check print jobs",
  get_print_job: "Could not check a print job",
  get_printer_status: "Could not check printer status",
};

function activityLabel(call: EveToolPart): string {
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
    const site = isRecord(call.input) && typeof call.input.url === "string" ? parseHostname(call.input.url) : null;
    const target = site ?? "a page";
    return phaseLabel(call.state, {
      running: `Reading ${target}`,
      completed: `Read ${target}`,
      failed: `Could not read ${target}`,
    });
  }
  if (isTerminalError(call.state) && call.name in failedPrintToolLabel) return failedPrintToolLabel[call.name];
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

/** Renders one visible tool call inside Eve's chat transcript. */
export function AgentToolPart({
  call,
  printerId,
  resuming,
  onDecide,
}: {
  call: EveToolPart;
  printerId: string;
  resuming: boolean;
  onDecide: (call: EveToolPart, optionId: string) => Promise<void>;
}) {
  if (call.name === "ask_question")
    return <QuestionCall call={call} disabled={resuming} onAnswer={(optionId) => onDecide(call, optionId)} />;
  if (call.name === "send_group_message")
    return <GroupMessageCall call={call} disabled={resuming} onDecide={(optionId) => onDecide(call, optionId)} />;
  if (call.name === "cancel_print_job")
    return <CancelPrintJobCall call={call} disabled={resuming} onDecide={(optionId) => onDecide(call, optionId)} />;
  if (!isPrintSlipTool(call.name))
    return (
      <Trace
        className="agent-trace"
        data-active={call.state === "running" || call.state === "streaming" || undefined}
      >
        <TraceLine>
          <TraceIcon>{activityIcon(call.name)}</TraceIcon>
          <TraceTitle>{activityLabel(call)}</TraceTitle>
        </TraceLine>
      </Trace>
    );
  // The slip stays folded until the person opens it, so it is a surprise on paper.
  const document = slipDocument(call);
  return (
    <Trace className="print-tool">
      <TraceCollapsible>
        <TraceCollapsibleTrigger disabled={document === undefined}>
          <TraceLine>
            <TraceIcon>
              <PrinterIcon />
            </TraceIcon>
            <TraceTitle>Print a receipt</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          {document !== undefined && <SlipPreview printerId={printerId} document={document} />}
        </TraceCollapsibleContent>
      </TraceCollapsible>
      <PrintCallStatus
        call={call}
        printerId={printerId}
        disabled={resuming}
        onDecide={(optionId) => onDecide(call, optionId)}
      />
    </Trace>
  );
}

/**
 * A question Eve asked with two or three choices, shown as buttons. Writing a message instead
 * answers it too: eve withdraws the question and Eve reads the message.
 */
function QuestionCall({
  call,
  disabled,
  onAnswer,
}: {
  call: EveToolPart;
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

type GroupMessageDraft =
  | {
      kind: "document";
      groupId: string;
      document: Record<string, unknown>;
      audience: MessageAudience;
      replyWindowHours: number;
    }
  | { kind: "legacy"; groupId: string; text: string };

type GroupDraftDestination = { groupName: string; audienceLabel: string; printerCount: number };
type GroupDraftPreview = { pngDataUrl: string; widthDots: number; heightDots: number };
type GroupDraftDisclosures = {
  hiddenMessages: { label: string; message: string }[];
  qrLinks: { label: string; href: string }[];
};
type GroupDraftPreviewState = {
  destination: GroupDraftDestination | null;
  preview?: GroupDraftPreview;
  disclosures?: GroupDraftDisclosures;
  refusal?: string;
};

function isMessageAudience(value: unknown): value is MessageAudience {
  if (!isRecord(value)) return false;
  if (value.kind === "everyone") return true;
  if (value.kind === "person") return typeof value.userId === "string";
  return value.kind === "printers" && Array.isArray(value.printerIds) && value.printerIds.every((id) => typeof id === "string");
}

function parseReplyWindowChoice(value: unknown): number {
  if (value === 0) return 0;
  if (typeof value === "number" && replyWindowHours.some((hours) => hours === value)) return value;
  return defaultReplyWindowHours;
}

/** The slip a send_group_message call drafted, once its input has arrived whole. */
function groupMessageDraft(call: EveToolPart): GroupMessageDraft | undefined {
  if (call.state === "streaming" || call.input === undefined) return undefined;
  const input = call.input;
  if (!isRecord(input) || typeof input.groupId !== "string") return undefined;
  if (isRecord(input.document) && isMessageAudience(input.audience)) {
    return {
      kind: "document",
      groupId: input.groupId,
      document: input.document,
      audience: input.audience,
      replyWindowHours: parseReplyWindowChoice(input.replyWindowHours),
    };
  }
  if (typeof input.text === "string") {
    return { kind: "legacy", groupId: input.groupId, text: input.text };
  }
  return undefined;
}

function parseDisclosures(value: unknown): GroupDraftDisclosures | undefined {
  if (!isRecord(value)) return undefined;
  const hiddenMessages = Array.isArray(value.hiddenMessages)
    ? value.hiddenMessages.filter(
        (item): item is { label: string; message: string } =>
          isRecord(item) && typeof item.label === "string" && typeof item.message === "string",
      )
    : [];
  const qrLinks = Array.isArray(value.qrLinks)
    ? value.qrLinks.filter(
        (item): item is { label: string; href: string } =>
          isRecord(item) && typeof item.label === "string" && typeof item.href === "string",
      )
    : [];
  return { hiddenMessages, qrLinks };
}

function replyWindowLabel(hours: number): string {
  if (hours === 0) return "Replies off";
  return `Replies open for ${hours} ${hours === 1 ? "hour" : "hours"}`;
}

function GroupDraftDisclosuresView({ disclosures }: { disclosures?: GroupDraftDisclosures }) {
  if (!disclosures || (!disclosures.hiddenMessages.length && !disclosures.qrLinks.length)) return null;
  return (
    <div className="group-disclosures stack compact">
      {disclosures.hiddenMessages.map((item, index) => (
        <div key={`hidden-${index}`} className="group-disclosure-item">
          <span className="text-meta">Hidden message · {item.label}</span>
          <p>{item.message}</p>
        </div>
      ))}
      {disclosures.qrLinks.map((item, index) => (
        <div key={`qr-${index}`} className="group-disclosure-item">
          <span className="text-meta">QR link · {item.label}</span>
          <p className="group-disclosure-link">{item.href}</p>
        </div>
      ))}
    </div>
  );
}

/**
 * Eve's draft of a slip for other people. Nothing is sent until the person presses Send here.
 * Renders the exact server-composed preview PNG, destination, reply window, and any hidden text or QR links.
 */
function GroupMessageCall({
  call,
  disabled,
  onDecide,
}: {
  call: EveToolPart;
  disabled: boolean;
  onDecide: (optionId: ApprovalOptionId) => Promise<void>;
}) {
  const draft = groupMessageDraft(call);
  const chosenOption = call.interaction?.answer?.optionId;
  const waiting = call.interaction?.status === "open" && !chosenOption;
  const sendingApproved =
    chosenOption === APPROVE_OPTION_ID && call.state !== "completed" && !isTerminalError(call.state);
  const showDecisionCard = waiting || sendingApproved;
  const approval = useOperation();
  const denial = useOperation();
  const approving = approval.pending || sendingApproved;
  const [previewExpanded, setPreviewExpanded] = useState(false);
  // undefined while loading; populated once preview-draft responds.
  const [loaded, setLoaded] = useState<GroupDraftPreviewState>();
  const [loadFailure, setLoadFailure] = useState("");

  const isDocumentDraft = draft?.kind === "document";
  const shouldFetchPreview = isDocumentDraft && (showDecisionCard || previewExpanded);
  const groupId = isDocumentDraft ? draft.groupId : undefined;
  const payloadKey = isDocumentDraft
    ? JSON.stringify({
        audience: draft.audience,
        document: draft.document,
        replyWindowHours: draft.replyWindowHours,
      })
    : undefined;

  useEffect(() => {
    if (!shouldFetchPreview || !groupId || !payloadKey) return;
    const request = new AbortController();
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const body = JSON.stringify({ ...JSON.parse(payloadKey), timeZone });
    fetch(`/api/groups/${encodeURIComponent(groupId)}/preview-draft`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      signal: request.signal,
    })
      .then(async (response) => {
        if (response.status === 401) throw new Error("Sign in again to check this receipt.");
        if (!response.ok && response.status !== 400 && response.status !== 422)
          throw new Error("This receipt preview could not be loaded. Reload to try again.");
        const data: unknown = await response.json();
        if (request.signal.aborted) return;
        const described = isRecord(data) && isRecord(data.destination) ? data.destination : null;
        const destination =
          described &&
          typeof described.groupName === "string" &&
          typeof described.audienceLabel === "string" &&
          typeof described.printerCount === "number"
            ? {
                groupName: described.groupName,
                audienceLabel: described.audienceLabel,
                printerCount: described.printerCount,
              }
            : null;
        const rawPreview = isRecord(data) && isRecord(data.preview) ? data.preview : null;
        const preview =
          rawPreview &&
          typeof rawPreview.pngDataUrl === "string" &&
          typeof rawPreview.widthDots === "number" &&
          typeof rawPreview.heightDots === "number"
            ? {
                pngDataUrl: rawPreview.pngDataUrl,
                widthDots: rawPreview.widthDots,
                heightDots: rawPreview.heightDots,
              }
            : undefined;
        const disclosures = isRecord(data) ? parseDisclosures(data.disclosures) : undefined;
        const refusal = isRecord(data) && typeof data.refusal === "string" ? data.refusal : undefined;
        setLoadFailure("");
        setLoaded({ destination, preview, disclosures, refusal });
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        setLoaded({ destination: null });
        setLoadFailure(
          error instanceof Error ? error.message : "This receipt preview could not be loaded. Reload to try again.",
        );
      });
    return () => {
      request.abort();
    };
  }, [shouldFetchPreview, groupId, payloadKey]);

  if (draft?.kind === "legacy") {
    return (
      <Trace>
        <TraceLine>
          <TraceIcon>
            <Send />
          </TraceIcon>
          <TraceTitle>Receipt for a group</TraceTitle>
        </TraceLine>
        <article className="slip" data-draft={waiting}>
          <p className="paper-text">{draft.text}</p>
        </article>
        {call.state === "completed" ? (
          <span className="text-meta">Sent</span>
        ) : call.state === "rejected" || call.state === "cancelled" || chosenOption === DENY_OPTION_ID ? (
          <span className="text-meta">Not sent</span>
        ) : call.state === "failed" ? (
          <span className="error">{call.error?.message ?? "This receipt could not be sent."}</span>
        ) : !call.interaction ? null : (
          <div className="stack compact">
            <p className="text-meta">This draft was created before an update. Dismiss it and ask again to send.</p>
            <div className="actions">
              <Button
                variant="ghost"
                pending={denial.pending}
                disabled={disabled}
                onClick={() => denial.run(() => onDecide(DENY_OPTION_ID))}
              >
                Don’t send
              </Button>
            </div>
            {denial.feedback}
          </div>
        )}
      </Trace>
    );
  }

  const destination = loaded?.destination;
  const printers = destination
    ? `${destination.printerCount} ${destination.printerCount === 1 ? "printer" : "printers"}`
    : "";
  const title =
    destination === null || (!shouldFetchPreview && !destination) ? (
      "Receipt for a group"
    ) : (
      <>Receipt for {destination ? destination.groupName : <TextPlaceholder width="6em" />}</>
    );

  const previewBody = isDocumentDraft && (
    <div className="stack compact">
      {destination !== null && (
        <p className="text-meta">
          To {destination ? destination.audienceLabel : <TextPlaceholder width="6em" />} ·{" "}
          {replyWindowLabel(draft.replyWindowHours)}
        </p>
      )}
      {loaded?.preview ? (
        <div className="slip slip-raster" data-draft={waiting || undefined}>
          <img
            src={loaded.preview.pngDataUrl}
            width={loaded.preview.widthDots}
            height={loaded.preview.heightDots}
            alt="Receipt preview"
          />
        </div>
      ) : loaded?.refusal ? (
        <p className="error">{loaded.refusal}</p>
      ) : destination === null ? null : (
        <span className="placeholder slip-raster-placeholder" />
      )}
      <GroupDraftDisclosuresView disclosures={loaded?.disclosures} />
    </div>
  );

  // Completed / terminal sends keep their preview folded until opened, matching print_on_my_printer.
  if (!showDecisionCard) {
    return (
      <Trace className="print-tool">
        <TraceCollapsible open={previewExpanded} onOpenChange={setPreviewExpanded}>
          <TraceCollapsibleTrigger disabled={!isDocumentDraft}>
            <TraceLine>
              <TraceIcon>
                <Send />
              </TraceIcon>
              <TraceTitle>{title}</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
          <TraceCollapsibleContent>
            {loadFailure ? <p className="error">{loadFailure}</p> : previewBody}
          </TraceCollapsibleContent>
        </TraceCollapsible>
        {call.state === "completed" ? (
          <span className="text-meta">Sent{destination ? ` to ${printers} in ${destination.groupName}` : ""}</span>
        ) : call.state === "rejected" || call.state === "cancelled" || chosenOption === DENY_OPTION_ID ? (
          <span className="text-meta">Not sent</span>
        ) : call.state === "failed" ? (
          <span className="error">{call.error?.message ?? "This receipt could not be sent."}</span>
        ) : null}
      </Trace>
    );
  }

  const blockedReason =
    destination === null
      ? loadFailure || "This receipt can no longer go there."
      : loaded?.refusal;

  return (
    <Trace className="print-tool">
      <TraceLine>
        <TraceIcon>
          <Send />
        </TraceIcon>
        <TraceTitle>{title}</TraceTitle>
      </TraceLine>
      {previewBody}
      {blockedReason ? (
        <div className="stack compact">
          {destination === null && <p className="error">{blockedReason}</p>}
          <Button
            variant="ghost"
            pending={denial.pending}
            disabled={disabled}
            onClick={() => denial.run(() => onDecide(DENY_OPTION_ID))}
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
              disabled={disabled || !destination || !loaded?.preview || denial.pending}
              onClick={() => approval.run(() => onDecide(APPROVE_OPTION_ID))}
            >
              {destination ? `Send to ${printers}` : "Send"}
            </Button>
            <Button
              variant="ghost"
              pending={denial.pending}
              disabled={disabled || approving}
              onClick={() => denial.run(() => onDecide(DENY_OPTION_ID))}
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

/** Confirmation card before Eve cancels one of the person's pending print jobs. */
function CancelPrintJobCall({
  call,
  disabled,
  onDecide,
}: {
  call: EveToolPart;
  disabled: boolean;
  onDecide: (optionId: ApprovalOptionId) => Promise<void>;
}) {
  const chosenOption = call.interaction?.answer?.optionId;
  const approval = useOperation();
  const denial = useOperation();
  const approving = approval.pending || chosenOption === APPROVE_OPTION_ID;
  const slipTitle =
    call.state !== "streaming" && isRecord(call.input) && typeof call.input.title === "string" && call.input.title.trim()
      ? call.input.title.trim()
      : null;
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
      ) : call.state === "rejected" || call.state === "cancelled" || chosenOption === DENY_OPTION_ID ? (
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
              onClick={() => approval.run(() => onDecide(APPROVE_OPTION_ID))}
            >
              Cancel print
            </Button>
            <Button
              size="sm"
              variant="ghost"
              pending={denial.pending}
              disabled={disabled || approving}
              onClick={() => denial.run(() => onDecide(DENY_OPTION_ID))}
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

/** Where one own-printer print call stands: queued, printed, stopped or failed. */
function PrintCallStatus({
  call,
  printerId,
  disabled,
  onDecide,
}: {
  call: EveToolPart;
  printerId: string;
  disabled: boolean;
  onDecide: (optionId: ApprovalOptionId) => Promise<void>;
}) {
  const chosenOption = call.interaction?.answer?.optionId;
  const approval = useOperation();
  const denial = useOperation();
  if (call.state === "completed") {
    const id = printJobId(call);
    return id ? <PrintJobStatus printerId={printerId} printJobId={id} /> : <span className="error">Print job ID missing.</span>;
  }
  if (call.state === "rejected" || call.state === "cancelled" || chosenOption === DENY_OPTION_ID)
    return <span className="text-meta">Print stopped</span>;
  // The transcript is a log, which announces what is added to it.
  if (call.state === "failed") return <span className="error">{call.error?.message ?? "This receipt could not be printed."}</span>;
  // Fallback for an open approval left behind by a pre-deploy resumed session.
  if (call.interaction?.status === "open" && !chosenOption) {
    const approving = approval.pending;
    return (
      <div className="stack compact">
        <div className="actions">
          <Button
            size="sm"
            pending={approving}
            disabled={disabled || denial.pending}
            onClick={() => approval.run(() => onDecide(APPROVE_OPTION_ID))}
          >
            Print now
          </Button>
          <Button
            size="sm"
            variant="ghost"
            pending={denial.pending}
            disabled={disabled || approving}
            onClick={() => denial.run(() => onDecide(DENY_OPTION_ID))}
          >
            Stop
          </Button>
        </div>
        {approval.feedback}
        {denial.feedback}
      </div>
    );
  }
  return (
    <span className="text-meta">
      <TextPlaceholder width="8em" />
    </span>
  );
}
