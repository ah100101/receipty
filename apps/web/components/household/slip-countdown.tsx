"use client";
import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "@/components/ui/button";

/** Five seconds to stop a print. It prints on its own when the time runs out. */
export function SlipCountdown({
  countsDown = true,
  disabled = false,
  summary,
  onPrint,
  onStop,
}: {
  /** False shows the same choice without a running clock. */
  countsDown?: boolean;
  disabled?: boolean;
  /** What is about to print, such as "2 slips · Friday Friends". */
  summary?: string;
  onPrint: () => void;
  onStop: () => void;
}) {
  const [seconds, setSeconds] = useState(5);
  const [paused, setPaused] = useState(!countsDown);
  const finish = useEffectEvent(onPrint);
  useEffect(() => {
    if (paused || disabled) return;
    if (!seconds) {
      finish();
      return;
    }
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [paused, disabled, seconds]);
  return (
    <section className="countdown stack">
      {summary && <p className="text-meta">{summary}</p>}
      <div className="row between countdown-status">
        <strong role="status">{paused ? "Waiting for you" : "Printing in " + seconds}</strong>
        {!paused && (
          <Button variant="ghost" onClick={() => setPaused(true)}>
            Pause
          </Button>
        )}
      </div>
      <progress max="5" value={5 - seconds} aria-label="Print countdown" />
      <div className="actions">
        <Button onClick={onPrint} disabled={disabled}>
          Print now
        </Button>
        <Button variant="outline" onClick={onStop} disabled={disabled}>
          Stop
        </Button>
      </div>
    </section>
  );
}
