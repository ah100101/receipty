// Times show in the viewer's own locale and time zone: docs/design.md. The server writes them in its own,
// the head script registers a single formatter, and each ClockTime invokes it before the first paint.

/**
 * `time` reads "4:00 PM". `feed` is the design's feed time: the time within 12 hours, then the
 * weekday, then the date. `deadline` adds the weekday or the date to the time when the moment is 12
 * hours or more away, before or after.
 */
export type ClockTimeForm = "time" | "feed" | "deadline";

// The head script carries this function's source, so it must not use anything outside itself.
export function formatInstant(instant: string, form: ClockTimeForm, now: number) {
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

/** Runs once in <head> before paint so each streamed ClockTime only emits a short call. */
export const clockTimeHeadScript = `window.__ct=function(i,s,f){var t=document.getElementById(i);if(t)t.textContent=(${formatInstant.toString()})(s,f,Date.now())}`;
