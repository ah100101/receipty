"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Disclosure } from "@/components/printswarm/disclosure";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveQuietHoursAction } from "@/lib/household/actions";
import { clockTimeLabel, timeZoneLabel, type QuietHours } from "@/lib/household/printer-identity";
import { useOperation } from "./household-controls";

/** A daily range during which slips wait at the printer. It uses the time zone of whoever saves it. */
export function QuietHoursForm({ printerId, quietHours }: { printerId: string; quietHours: QuietHours | null }) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [start, setStart] = useState(quietHours?.start ?? "22:00");
  const [end, setEnd] = useState(quietHours?.end ?? "07:00");
  const [status, setStatus] = useState("");
  function save(next: { start: string; end: string } | null) {
    run(async () => {
      setStatus("");
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!(await saveQuietHoursAction(printerId, next && { ...next, timeZone })))
        throw new Error(start === end ? "Choose a different end time." : "Could not save quiet hours.");
      if (!next) {
        setStart("22:00");
        setEnd("07:00");
      }
      setStatus(next ? "Quiet hours saved" : "Quiet hours cleared");
      router.refresh();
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
          save({ start, end });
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
          {quietHours ? " · " + timeZoneLabel(quietHours.timeZone) : ""}. Slips wait and print when quiet hours end.
        </p>
        {feedback}
        {status && (
          <p className="text-meta" role="status">
            {status}
          </p>
        )}
        <div className="actions">
          <Button
            type="submit"
            disabled={pending || start === end || (start === quietHours?.start && end === quietHours?.end)}
          >
            Save quiet hours
          </Button>
          {quietHours && (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => save(null)}>
              Clear schedule
            </Button>
          )}
        </div>
      </form>
    </Disclosure>
  );
}
