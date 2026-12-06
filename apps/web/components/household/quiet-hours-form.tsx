"use client";
import { useState } from "react";
import { Disclosure } from "./disclosure";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveQuietHoursAction } from "@/lib/household/actions";
import { clockTimeLabel, timeZoneLabel, type QuietHours } from "@receipty/shared/printer-identity";
import { useOperation } from "./use-operation";
import { StatusLine } from "./common";

/** A daily range during which slips wait at the printer. It uses the time zone of whoever saves it. */
export function QuietHoursForm({ printerId, quietHours }: { printerId: string; quietHours: QuietHours | null }) {
  const save = useOperation();
  const clear = useOperation();
  const [start, setStart] = useState(quietHours?.start ?? "22:00");
  const [end, setEnd] = useState(quietHours?.end ?? "07:00");
  const [status, setStatus] = useState("");
  function saveSchedule(operation: ReturnType<typeof useOperation>, next: { start: string; end: string } | null) {
    operation.run(async () => {
      setStatus("");
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const refusal = await saveQuietHoursAction(printerId, next && { ...next, timeZone });
      if (refusal) throw new Error(refusal.reason);
      if (!next) {
        setStart("22:00");
        setEnd("07:00");
      }
      setStatus(next ? "Quiet hours saved" : "Quiet hours cleared");
    });
  }
  return (
    <Disclosure
      title={
        <>
          Quiet hours{" "}
          <small>{quietHours ? clockTimeLabel(quietHours.start) + " – " + clockTimeLabel(quietHours.end) : "Off"}</small>
        </>
      }
    >
      <form
        className="stack compact"
        onSubmit={(event) => {
          event.preventDefault();
          saveSchedule(save, { start, end });
        }}
      >
        <div className="time-range">
          <label className="field">
            From
            <Input name="start" type="time" required value={start} onChange={(event) => setStart(event.target.value)} />
          </label>
          <label className="field">
            Until
            <Input name="end" type="time" required value={end} onChange={(event) => setEnd(event.target.value)} />
          </label>
        </div>
        <p className="text-meta">
          Every day{end < start ? ", overnight" : ""}
          {quietHours ? " · " + timeZoneLabel(quietHours.timeZone) : ""}. Receipts wait and print when quiet hours end.
        </p>
        {save.feedback}
        {clear.feedback}
        <StatusLine message={status} />
        <div className="actions">
          <Button type="submit" pending={save.pending} disabled={clear.pending}>
            Save quiet hours
          </Button>
          {quietHours && (
            <Button
              type="button"
              variant="ghost"
              pending={clear.pending}
              disabled={save.pending}
              onClick={() => saveSchedule(clear, null)}
            >
              Clear schedule
            </Button>
          )}
        </div>
      </form>
    </Disclosure>
  );
}
