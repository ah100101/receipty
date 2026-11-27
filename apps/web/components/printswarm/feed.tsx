"use client";
import { useEffect, useRef, useState } from "react";
import { Settings } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getGroupFeed, feedTime, printAvailability } from "@/lib/prototype/data";
import { people, PROTOTYPE_NOW, type FeedEntry, type Delivery } from "@/lib/prototype/fixtures";
import { Disclosure } from "./disclosure";
import { PageHeader } from "./shell-parts";
import { GroupMosaic, Avatar } from "./identity";
import { ReviewLink, updateReview, useReview } from "./review";
import { type Destination, useDestination } from "./destination";
import { DeliveryLine } from "./delivery";
import { Slip } from "./slip";
import { Unavailable } from "./common";

export function FeedHeader(props: Destination) {
  const { group, allowed, data, owned, base } = useDestination(props);
  if (!group || !allowed)
    return <Unavailable home={owned[0] && "/printers/" + owned[0].id + "/console"} />;
  const personId = props.personId as keyof typeof people | undefined;
  const person = personId && (data.profiles[personId]?.name ?? people[personId]);
  return (
    <PageHeader
      icon={
        person ? (
          <Avatar
            name={person}
            image={personId && data.profiles[personId]?.avatar}
            color={data.printers.find((p) => personId && p.members.includes(personId))?.color}
          />
        ) : (
          <GroupMosaic group={group} printers={data.printers} />
        )
      }
      title={person ?? group.name}
      action={
        !personId && (
          <ReviewLink
            href={base + "/settings"}
            className={buttonVariants({ variant: "ghost", className: "group-settings-link" })}
            aria-label="Group settings"
            title="Group settings"
          >
            <Settings aria-hidden="true" />
            <span>Group settings</span>
          </ReviewLink>
        )
      }
    />
  );
}
function FeedItem({ entry, selected }: { entry: FeedEntry; selected: boolean }) {
  const { data, scenario } = useReview();
  if (entry.event) return <p className="join-line text-meta">{entry.event}</p>;
  const deliveries = entry.deliveries.map((delivery): Delivery => {
    const printer = data.printers.find((printer) => printer.id === delivery.printerId);
    if (
      printer &&
      !entry.id.startsWith("send-") &&
      ((scenario === "offline" && printer.id === "lantern") ||
        (scenario === "quiet" && printer.id === "fig" && printer.quietHours === undefined))
    ) {
      return { ...delivery, ...printAvailability(printer, scenario) };
    }
    return delivery;
  });
  const labels = {
    printed: "printed",
    held: "napping",
    queued: "queued",
    offline: "offline",
    failed: "retrying",
    expired: "expired",
  };
  const summary = Object.entries(labels)
    .flatMap(([state, label]) => {
      const count = deliveries.filter((d) => d.state === state).length;
      return count ? [count + " " + label] : [];
    })
    .join(" · ");
  return (
    <article className="feed-item" data-selected={selected}>
      <Slip
        document={entry.document}
        printer={data.printers.find((p) => p.id === entry.document.printerId)}
      />
      <div className="feed-caption">
        <p className="text-meta">
          <strong>{data.profiles[entry.author]?.name ?? people[entry.author]}</strong>{" "}
          {entry.action} · {feedTime(entry.created)}
        </p>
        {deliveries.length > 0 && (
          <Disclosure
            className="delivery-details"
            title={summary}
            label={"Delivery details: " + summary}
          >
            <div className="delivery-list">
              {deliveries.map((d) => {
                const printer = data.printers.find((p) => p.id === d.printerId)!;
                return (
                  <div key={printer.id}>
                    <DeliveryLine printer={printer} delivery={d} />
                    {d.documents && (
                      <Disclosure className="party-strips" title="View party strips">
                        {d.documents.map((doc, i) => (
                          <Slip key={i} document={doc} />
                        ))}
                      </Disclosure>
                    )}
                  </div>
                );
              })}
            </div>
          </Disclosure>
        )}
      </div>
    </article>
  );
}
export function FeedHistory(props: Destination) {
  const { group, data, viewer, owned, allowed } = useDestination(props);
  const reader = useRef<HTMLDivElement>(null);
  const [selection, setSelection] = useState<{ id: string; newest: string }>();
  if (!group || !allowed) return null;
  const feed = getGroupFeed(
    data.feed,
    group,
    viewer,
    owned,
    props.personId as keyof typeof people | undefined,
  );
  const firstSlip = feed.find((entry) => !entry.event);
  const selectedId =
    selection?.newest === firstSlip?.id && feed.some((entry) => entry.id === selection?.id)
      ? selection?.id
      : firstSlip?.id;
  return (
    <div className="feed-workspace" data-has-slips={Boolean(firstSlip)}>
      {firstSlip && (
        <section className="history-index" aria-labelledby="history-title">
          <h2 id="history-title">Print history</h2>
          <fieldset>
            <legend className="sr-only">Select a slip to read</legend>
            {feed.map((entry) => {
              if (entry.event)
                return (
                  <p className="history-event" key={entry.id}>
                    {entry.event}
                  </p>
                );
              const author = data.profiles[entry.author]?.name ?? people[entry.author];
              const excerpt = entry.document.elements.find(
                (element) => element.type === "text" || element.type === "heading",
              );
              return (
                <label className="history-row" key={entry.id}>
                  <input
                    className="sr-only"
                    type="radio"
                    name="selected-slip"
                    aria-controls="slip-reading-pane"
                    checked={selectedId === entry.id}
                    onChange={() => {
                      setSelection({ id: entry.id, newest: firstSlip.id });
                      reader.current?.scrollTo({ top: 0 });
                    }}
                  />
                  <Avatar
                    name={author}
                    image={data.profiles[entry.author]?.avatar}
                    color={data.printers.find((p) => p.members.includes(entry.author))?.color}
                  />
                  <span className="history-excerpt">
                    <strong>{author}</strong>
                    <span>
                      {excerpt && "text" in excerpt ? excerpt.text : entry.document.title}
                    </span>
                  </span>
                  <small>{feedTime(entry.created)}</small>
                </label>
              );
            })}
          </fieldset>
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
        {feed.length ? (
          feed.map((entry) => (
            <FeedItem key={entry.id} entry={entry} selected={selectedId === entry.id} />
          ))
        ) : (
          <p className="empty-feed">No slips yet.</p>
        )}
      </div>
    </div>
  );
}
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
