"use client";
import { useEffect, useState } from "react";
import type { Delivery } from "@/lib/print/delivery";
import { DeliveryWords } from "./delivery-words";
import { TextPlaceholder } from "./placeholders";

// The slips Eve prints, as the chat shows them: the slip drawn as it prints, and where it has got to.
// The open chat and earlier chats both show them.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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
  if (!response.ok) throw new Error("This receipt could not be checked. Reload the page to try again.");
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
export function PrintJobStatus({ printerId, printJobId }: { printerId: string; printJobId: string }) {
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
            setFailure(error instanceof Error ? error.message : "This receipt could not be checked.");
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

function hasPendingWorkspaceImage(document: unknown): boolean {
  if (!isRecord(document) || !Array.isArray(document.elements)) return false;
  return document.elements.some(
    (element) =>
      isRecord(element) && element.type === "image" && typeof element.path === "string" && typeof element.mediaId !== "string",
  );
}

/** The slip exactly as the printer will print it. */
export function SlipPreview({ printerId, document }: { printerId: string; document: unknown }) {
  const pendingWorkspaceImage = hasPendingWorkspaceImage(document);
  const [slip, setSlip] = useState<{ pngDataUrl?: string; widthDots?: number; heightDots?: number; problem?: string }>({});
  const serialized = JSON.stringify(document);
  useEffect(() => {
    if (pendingWorkspaceImage) return;
    const request = new AbortController();
    fetch(`/api/printers/${printerId}/print-previews`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: serialized,
      signal: request.signal,
    })
      .then(async (response) => {
        const result: unknown = await response.json().catch(() => null);
        if (request.signal.aborted) return;
        if (isRecord(result) && result.outcome === "rendered" && typeof result.pngDataUrl === "string") {
          setSlip({
            pngDataUrl: result.pngDataUrl,
            widthDots: typeof result.widthDots === "number" ? result.widthDots : undefined,
            heightDots: typeof result.heightDots === "number" ? result.heightDots : undefined,
          });
          return;
        }
        if (isRecord(result) && typeof result.reason === "string") {
          setSlip({ problem: result.reason });
          return;
        }
        throw new Error("This receipt could not be drawn. Try again.");
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        setSlip({ problem: error instanceof Error ? error.message : "This receipt could not be drawn. Try again." });
      });
    return () => {
      request.abort();
    };
  }, [pendingWorkspaceImage, printerId, serialized]);
  if (pendingWorkspaceImage) return <p className="text-meta">Preview will appear once this receipt prints.</p>;
  if (slip.problem) return <p className="error">{slip.problem}</p>;
  if (!slip.pngDataUrl) return <span className="placeholder slip-raster-placeholder" />;
  return (
    <div className="slip slip-raster">
      <img src={slip.pngDataUrl} width={slip.widthDots} height={slip.heightDots} alt="Receipt preview" />
    </div>
  );
}
