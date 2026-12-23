"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ClockTime } from "./clock-time";
import { Avatar } from "./identity";

export type FeedEntry =
  | {
      kind: "slip";
      id: string;
      senderName: string;
      senderPhotoMediaId: string | null;
      senderColor?: string;
      excerpt: string;
      sentAt: Date;
      /** The slip and its caption, drawn on the server. */
      slip: ReactNode;
    }
  | { kind: "event"; id: string; text: string };

function latestSlipId(entries: readonly FeedEntry[]): string | undefined {
  for (let index = entries.length - 1; index >= 0; index--) {
    if (entries[index].kind === "slip") return entries[index].id;
  }
  return undefined;
}

/**
 * Sent slips and one-line group events, chronological (oldest at top, newest at bottom above the
 * composer). Wide screens list them beside a reading pane that shows the chosen slip; phones show
 * everything in one bottom-pinned column. A new slip becomes the chosen one.
 */
export function MessageFeed({
  entries,
  unsettled,
  earlierPaging,
  latestPaging,
}: {
  entries: FeedEntry[];
  /** True while a slip may still change state soon, which keeps the page checking. */
  unsettled: boolean;
  /** Link to earlier slips, shown at the top of the list and phone feed. */
  earlierPaging: ReactNode;
  /** Link back to the latest slips when viewing an earlier page, shown at the bottom. */
  latestPaging: ReactNode;
}) {
  const reader = useRef<HTMLDivElement>(null);
  // Slips sent after the newest one on the page when it opened arrive like paper leaving a printer.
  const [newestTimeAtOpen] = useState(() =>
    Math.max(...entries.map((entry) => (entry.kind === "slip" ? entry.sentAt.getTime() : -Infinity))),
  );
  const [selection, setSelection] = useState<{ id: string; newestId: string }>();
  const newestId = latestSlipId(entries);
  const selectedId =
    selection?.newestId === newestId && entries.some((entry) => entry.id === selection?.id) ? selection?.id : newestId;
  return (
    <div className="feed-workspace" data-has-slips={newestId !== undefined}>
      {newestId !== undefined && (
        <section className="history-index" aria-labelledby="history-title">
          <div className="history-index-inner">
            <h2 id="history-title">Print history</h2>
            {earlierPaging}
            <fieldset>
              <legend className="sr-only">Select a receipt to read</legend>
              {entries.map((entry) =>
                entry.kind === "event" ? (
                  <p className="history-event" key={entry.id}>
                    {entry.text}
                  </p>
                ) : (
                  <label className="history-row" key={entry.id}>
                    <input
                      className="sr-only"
                      type="radio"
                      name="selected-slip"
                      aria-controls="slip-reading-pane"
                      checked={selectedId === entry.id}
                      onChange={() => {
                        setSelection({ id: entry.id, newestId });
                        reader.current?.scrollTo({ top: 0 });
                      }}
                    />
                    <Avatar name={entry.senderName} color={entry.senderColor} photoMediaId={entry.senderPhotoMediaId} />
                    <span className="history-excerpt">
                      <strong>{entry.senderName}</strong>
                      <span>{entry.excerpt}</span>
                    </span>
                    <small>
                      <ClockTime instant={entry.sentAt} form="feed" />
                    </small>
                  </label>
                ),
              )}
            </fieldset>
            {latestPaging}
          </div>
        </section>
      )}
      <div
        ref={reader}
        id="slip-reading-pane"
        className="content feed-history"
        tabIndex={0}
        role="region"
        aria-label="Printed receipts"
      >
        <div className="feed-history-inner">
          {earlierPaging}
          {entries.length ? (
            entries.map((entry) =>
              entry.kind === "event" ? (
                <p className="join-line text-meta" key={entry.id}>
                  {entry.text}
                </p>
              ) : (
                <FeedItem
                  key={entry.id}
                  selected={selectedId === entry.id}
                  arrived={entry.sentAt.getTime() > newestTimeAtOpen}
                >
                  {entry.slip}
                </FeedItem>
              ),
            )
          ) : (
            <p className="empty-feed">No receipts yet.</p>
          )}
          {latestPaging}
        </div>
      </div>
      {/* Each new slip gives the checks a fresh two minutes. */}
      <FeedRefresher key={newestId} active={unsettled} />
    </div>
  );
}

/**
 * One slip in the feed. One that `arrived` while the page was open slides down 8 px and fades in over
 * 200 ms, as docs/design.md asks. With reduced motion it only fades.
 */
function FeedItem({ selected, arrived, children }: { selected: boolean; arrived: boolean; children: ReactNode }) {
  const item = useRef<HTMLElement>(null);
  // A page kept in the background reruns its effects when it shows again. The slip arrives once.
  const shown = useRef(false);
  useLayoutEffect(() => {
    if (!arrived || shown.current) return;
    shown.current = true;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    item.current!.animate(
      still ? { opacity: [0, 1] } : { opacity: [0, 1], translate: ["0 -8px", "0 0"] },
      { duration: 200, easing: "ease-out" },
    );
  }, [arrived]);
  return (
    <article ref={item} className="feed-item" data-selected={selected}>
      {children}
    </article>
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
