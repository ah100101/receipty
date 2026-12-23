"use client";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { useOperation } from "./use-operation";

/**
 * Five seconds to stop a Photo Booth print. It prints on its own when the time runs out. Focus
 * starts on Pause, which reads the time left, so someone on a keyboard can stop the print in time.
 */
export function SlipCountdown({
  summary,
  preview,
  onPrint,
  onStop,
}: {
  /** What is about to print, such as "2 slips · Friday Friends". */
  summary?: string;
  /** The paper about to print, shown with the summary beside it, such as the booth's contact sheet. */
  preview?: ReactNode;
  onPrint: () => Promise<void>;
  onStop: () => void | Promise<void>;
}) {
  const [seconds, setSeconds] = useState(5);
  const [reducedMotion, setReducedMotion] = useState(false);
  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  // "waiting" is for the person to choose after a print started by the clock fails.
  const [clock, setClock] = useState<"counting" | "paused" | "waiting">("counting");
  const print = useOperation();
  const stop = useOperation();
  const pauseButton = useRef<HTMLButtonElement>(null);
  const printNowButton = useRef<HTMLButtonElement>(null);
  const statusId = useId();
  const sending = print.pending;
  const counting = clock === "counting" && !sending;
  const status = sending
    ? "Printing now"
    : clock === "paused"
      ? "Paused"
      : clock === "waiting"
        ? "Waiting for you"
        : "Printing in " + seconds;

  /** Pause leaves when the clock stops, so focus on it moves to Print now. */
  function stopClock(next: "paused" | "waiting") {
    const pauseHadFocus = document.activeElement === pauseButton.current;
    flushSync(() => setClock(next));
    if (pauseHadFocus) printNowButton.current?.focus();
  }

  function printNow() {
    // The clock has done its job. A print that fails waits here for the person, rather than printing again.
    stopClock("waiting");
    print.run(onPrint);
  }
  const finish = useEffectEvent(printNow);
  useEffect(() => {
    if (clock !== "counting" || !seconds) return;
    const timer = window.setTimeout(() => {
      setSeconds(seconds - 1);
      if (seconds === 1) finish();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [clock, seconds]);
  return (
    <section className="countdown stack">
      {preview ? (
        <div className="countdown-paper">
          {preview}
          <div className="stack compact">
            <p>{summary}</p>
          </div>
        </div>
      ) : (
        summary && <p className="text-meta">{summary}</p>
      )}
      <div className="row between countdown-status">
        <strong id={statusId}>{status}</strong>
        {counting && (
          <Button
            ref={pauseButton}
            variant="ghost"
            autoFocus
            aria-describedby={statusId}
            onClick={() => stopClock("paused")}
          >
            Pause
          </Button>
        )}
      </div>
      {/* Pause reads the seconds as it takes focus. Read aloud each second, they would drown out the page. */}
      <span className="sr-only" role="status">
        {counting ? "" : status}
      </span>
      {/* Under reduced motion the progress bar stays static while the seconds still count down in text. */}
      <progress max="5" value={sending ? 5 : reducedMotion ? 0 : 5 - seconds} aria-label="Print countdown" />
      <div className="actions">
        <Button ref={printNowButton} onClick={printNow} pending={sending} disabled={stop.pending}>
          Print now
        </Button>
        <Button
          variant="outline"
          pending={stop.pending}
          disabled={sending}
          onClick={() => {
            stopClock("paused");
            stop.run(async () => onStop());
          }}
        >
          Stop
        </Button>
      </div>
      {print.feedback}
      {stop.feedback}
    </section>
  );
}
