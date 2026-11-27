"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { localTimeLabel, printAvailability, quietHoursFor } from "@/lib/prototype/data";
import type { Printer, QuietRange } from "@/lib/prototype/fixtures";
import { Disclosure } from "./disclosure";
import { updateReview } from "./review";

export function QuietHours({ printer, scenario }: { printer: Printer; scenario: string }) {
  const range = quietHoursFor(printer, scenario);
  const [start, setStart] = useState(range?.start ?? "22:00");
  const [end, setEnd] = useState(range?.end ?? "07:00");
  const [error, setError] = useState("");
  function save(quietHours: QuietRange | null) {
    updateReview((data) => {
      const updated = { ...printer, quietHours };
      const availability = printAvailability(updated, scenario);
      return {
        ...data,
        printers: data.printers.map((p) => (p.id === printer.id ? updated : p)),
        feed: data.feed.map((job) => ({
          ...job,
          deliveries: job.deliveries.map((delivery) =>
            delivery.printerId === printer.id &&
            (delivery.state === "held" || delivery.state === "queued")
              ? { ...delivery, ...availability }
              : delivery,
          ),
        })),
      };
    });
    if (!quietHours) {
      setStart("22:00");
      setEnd("07:00");
    }
    setError("");
    toast.success(quietHours ? "Quiet hours saved" : "Quiet hours cleared");
  }
  return (
    <Disclosure
      title={
        <>
          Quiet hours{" "}
          <small>
            {range ? localTimeLabel(range.start) + " – " + localTimeLabel(range.end) : "Off"}
          </small>
        </>
      }
    >
      <form
        className="stack compact"
        onSubmit={(event) => {
          event.preventDefault();
          if (start === end) {
            setError("Choose a different end time.");
            return;
          }
          save({ start, end });
        }}
      >
        <div className="time-range">
          <label className="field">
            From
            <Input
              name="start"
              type="time"
              required
              value={start}
              onChange={(event) => {
                setStart(event.target.value);
                setError("");
              }}
            />
          </label>
          <label className="field">
            Until
            <Input
              name="end"
              type="time"
              required
              value={end}
              onChange={(event) => {
                setEnd(event.target.value);
                setError("");
              }}
            />
          </label>
        </div>
        <p className="text-meta">Every day{end < start ? ", overnight" : ""} · Chicago time</p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <Button type="submit" disabled={start === range?.start && end === range?.end}>
            Save quiet hours
          </Button>
          {range && (
            <Button type="button" variant="ghost" onClick={() => save(null)}>
              Clear schedule
            </Button>
          )}
        </div>
      </form>
    </Disclosure>
  );
}
