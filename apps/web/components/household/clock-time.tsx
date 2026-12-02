"use client";
import { useId, useState } from "react";

// Times show in the viewer's own locale and time zone: docs/design.md. The server writes them in its own,
// an inline script corrects them before the first paint, and client navigations format them in the
// browser. Next's guide: Preventing flash before hydration, "Dates and formatting".

/**
 * `time` reads "4:00 PM". `feed` is the design's feed time: the time within 12 hours, then the
 * weekday, then the date. `deadline` adds the weekday or the date to the time when the moment is 12
 * hours or more away, before or after.
 */
type ClockTimeForm = "time" | "feed" | "deadline";

// The inline script carries this function's source, so it must not use anything outside itself.
function formatInstant(instant: string, form: ClockTimeForm, now: number) {
  const moment = new Date(instant);
  const hoursAgo = (now - moment.getTime()) / 3600000;
  if (form === "feed" && hoursAgo >= 12)
    return moment.toLocaleDateString(undefined, hoursAgo < 7 * 24 ? { weekday: "long" } : { month: "short", day: "numeric" });
  if (form === "deadline" && Math.abs(hoursAgo) >= 12)
    return moment.toLocaleString(
      undefined,
      Math.abs(hoursAgo) < 6 * 24
        ? { weekday: "long", hour: "numeric", minute: "2-digit" }
        : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
    );
  return moment.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** Runs during HTML parsing on a full load. On the client it is inert text, so React never runs it. */
function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function ClockTime({ instant, form = "time" }: { instant: Date; form?: ClockTimeForm }) {
  const id = useId();
  // The feed form compares against now. Its thresholds are 12 hours and a week, so the time of the
  // first render is close enough. React's purity rule documents this pattern for the current time.
  const [now] = useState(() => Date.now());
  const iso = instant.toISOString();
  return (
    <>
      <time id={id} dateTime={iso} suppressHydrationWarning>
        {formatInstant(iso, form, now)}
      </time>
      <InlineScript
        html={`{var t=document.getElementById(${JSON.stringify(id)});if(t)t.textContent=(${formatInstant.toString()})(${JSON.stringify(iso)},${JSON.stringify(form)},Date.now())}`}
      />
    </>
  );
}
