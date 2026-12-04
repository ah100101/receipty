"use client";
import { useId, useState } from "react";
import { formatInstant, type ClockTimeForm } from "@/lib/household/clock-time";

// Times show in the viewer's own locale and time zone: docs/design.md. The server writes them in its own,
// the head script corrects them before the first paint via window.__ct, and client navigations format them
// directly in the browser. Next's guide: Preventing flash before hydration, "Dates and formatting".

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
      <time id={id} dateTime={iso} className="tabular-nums" suppressHydrationWarning>
        {formatInstant(iso, form, now)}
      </time>
      <InlineScript html={`window.__ct&&window.__ct(${JSON.stringify(id)},${JSON.stringify(iso)},${JSON.stringify(form)})`} />
    </>
  );
}
