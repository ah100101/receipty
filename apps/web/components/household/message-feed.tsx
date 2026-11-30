"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/printswarm/identity";

export type FeedEntry = {
  id: string;
  senderName: string;
  senderColor?: string;
  excerpt: string;
  sentAgo: string;
  /** The slip and its caption, drawn on the server. */
  slip: ReactNode;
};

/**
 * Sent slips, newest first. Wide screens list them beside a reading pane that shows the chosen one.
 * Phones show every slip in one feed. A new slip becomes the chosen one.
 */
export function MessageFeed({
  entries,
  unsettled,
  paging,
}: {
  entries: FeedEntry[];
  /** True while a slip may still change state soon, which keeps the page checking. */
  unsettled: boolean;
  /** Links to earlier or the latest slips. Shown under the list on wide screens and under the feed on phones. */
  paging: ReactNode;
}) {
  const reader = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ id: string; newestId: string }>();
  const newestId = entries[0]?.id;
  const selectedId =
    selection?.newestId === newestId && entries.some((entry) => entry.id === selection?.id) ? selection?.id : newestId;
  return (
    <div className="feed-workspace" data-has-slips={entries.length > 0}>
      {entries.length > 0 && (
        <section className="history-index" aria-labelledby="history-title">
          <h2 id="history-title">Print history</h2>
          <fieldset>
            <legend className="sr-only">Select a slip to read</legend>
            {entries.map((entry) => (
              <label className="history-row" key={entry.id}>
                <input
                  className="sr-only"
                  type="radio"
                  name="selected-slip"
                  aria-controls="slip-reading-pane"
                  checked={selectedId === entry.id}
                  onChange={() => {
                    setSelection({ id: entry.id, newestId: newestId! });
                    reader.current?.scrollTo({ top: 0 });
                  }}
                />
                <Avatar name={entry.senderName} color={entry.senderColor} />
                <span className="history-excerpt">
                  <strong>{entry.senderName}</strong>
                  <span>{entry.excerpt}</span>
                </span>
                <small>{entry.sentAgo}</small>
              </label>
            ))}
          </fieldset>
          {paging}
        </section>
      )}
      <div
        ref={reader}
        id="slip-reading-pane"
        className="content feed-history"
        tabIndex={0}
        role="region"
        aria-label="Printed slips"
      >
        {entries.length ? (
          entries.map((entry) => (
            <article className="feed-item" key={entry.id} data-selected={selectedId === entry.id}>
              {entry.slip}
            </article>
          ))
        ) : (
          <p className="empty-feed">No slips yet.</p>
        )}
        {paging}
      </div>
      <FeedRefresher active={unsettled} />
    </div>
  );
}

/** Reloads the page's data every five seconds while a slip is still on its way, for up to two minutes. */
function FeedRefresher({ active }: { active: boolean }) {
  const router = useRouter();
  const [checksLeft, setChecksLeft] = useState(24);
  useEffect(() => {
    if (!active || !checksLeft) return;
    const timer = window.setTimeout(() => {
      router.refresh();
      setChecksLeft(checksLeft - 1);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [active, checksLeft, router]);
  return null;
}
