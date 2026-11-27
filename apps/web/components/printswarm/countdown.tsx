"use client";
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { PrintDocument } from "@/lib/prototype/print-document";
import type { Printer } from "@/lib/prototype/fixtures";
import { PrinterName, PrinterTile } from "./identity";
import { Slip } from "./slip";
export function PrintCountdown({
  document,
  destinations,
  summary,
  children,
  onPrint,
  onStop,
}: {
  document: PrintDocument;
  destinations: Printer[];
  summary: string;
  children?: ReactNode;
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
  return (
    <section className="countdown card stack">
      <div className="countdown-paper">
        <Slip document={document} />
        <div className="stack compact">
          <h2>Ready to print</h2>
          <p>{summary}</p>
          {destinations.map((p) => (
            <div className="row" key={p.id}>
              <PrinterTile printer={p} size={20} />
              <PrinterName printer={p} />
            </div>
          ))}
        </div>
      </div>
      {children && (
        <div
          onFocusCapture={() => setPaused(true)}
          onPointerDownCapture={() => setPaused(true)}
          onChangeCapture={() => setPaused(true)}
        >
          {children}
        </div>
      )}
      <div className="row between">
        <strong role="status">{paused ? "Paused" : "Printing in " + seconds}</strong>
        {!paused && (
          <Button variant="ghost" onClick={() => setPaused(true)}>
            Pause
          </Button>
        )}
      </div>
      <progress max="5" value={paused ? seconds : 5 - seconds} aria-label="Print countdown" />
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
