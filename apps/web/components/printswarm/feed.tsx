"use client";
import { useEffect } from "react";
import { PROTOTYPE_NOW } from "@/lib/prototype/fixtures";
import { updateReview, useReview } from "./review";

/** Prototype only: marks a queued fixture slip as printed after a moment. */
export function DeliveryClock() {
  const { data } = useReview();
  const queued = data.feed
    .filter((e) => e.id.startsWith("send-") && e.deliveries.some((d) => d.state === "queued"))
    .map((e) => e.id)
    .join(",");
  useEffect(() => {
    if (!queued) return;
    const ids = new Set(queued.split(","));
    const timer = window.setTimeout(
      () =>
        updateReview((s) => ({
          ...s,
          feed: s.feed.map((e) =>
            ids.has(e.id)
              ? {
                  ...e,
                  deliveries: e.deliveries.map((d) =>
                    d.state === "queued" ? { ...d, state: "printed", printedAt: PROTOTYPE_NOW } : d,
                  ),
                }
              : e,
          ),
        })),
      2200,
    );
    return () => window.clearTimeout(timer);
  }, [queued]);
  return null;
}
