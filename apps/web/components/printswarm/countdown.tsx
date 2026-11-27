"use client";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { PrintDocument } from "@/lib/prototype/print-document";
import type { Printer } from "@/lib/prototype/fixtures";
import { Slip } from "./slip";
export function PrintCountdown({
  document,
  destinations,
  summary,
  children,
  preview,
  showPaper = true,
  onPrint,
  onStop,
}: {
  document: PrintDocument;
  destinations: Printer[];
  summary: string;
  children?: ReactNode;
  preview?: ReactNode;
  showPaper?: boolean;
  onPrint: () => void;
  onStop: () => void;
}) {
  const [seconds, setSeconds] = useState(5);
  const [paused, setPaused] = useState(false);
  const finish = useEffectEvent(onPrint);
  useEffect(() => {
    if (paused) return;
    if (!seconds) {
      finish();
      return;
    }
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [paused, seconds]);
  const choices = children && (
    <div
      onFocusCapture={() => setPaused(true)}
      onPointerDownCapture={() => setPaused(true)}
      onChangeCapture={() => setPaused(true)}
    >
      {children}
    </div>
  );
  return (
    <section className="countdown stack">
      {showPaper && (
        <div className="countdown-paper">
          {preview ?? (
            <div className="countdown-preview" role="region" aria-label="Slip preview" tabIndex={0}>
              <Slip document={document} />
            </div>
          )}
          <div className="stack compact">
            <p>{summary}</p>
            <p className="text-meta">{destinations.map((printer) => printer.name).join(", ")}</p>
          </div>
          {preview && choices}
        </div>
      )}
      {!preview && choices}
      <div className="row between countdown-status">
        <strong role="status">{paused ? "Paused" : "Printing in " + seconds}</strong>
        {!paused && (
          <Button variant="ghost" onClick={() => setPaused(true)}>
            Pause
          </Button>
        )}
      </div>
      <progress max="5" value={5 - seconds} aria-label="Print countdown" />
      <div className="actions">
        <Button onClick={onPrint} disabled={!destinations.length}>
          Print now
        </Button>
        <Button variant="outline" onClick={onStop}>
          Stop
        </Button>
      </div>
    </section>
  );
}
