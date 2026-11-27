"use client";
import { useEffect } from "react";
import { Settings2 } from "lucide-react";
import { getGroupFeed, feedTime, clockTime } from "@/lib/prototype/data";
import { people, PROTOTYPE_NOW, type FeedEntry } from "@/lib/prototype/fixtures";
import { PageHeader } from "./shell-parts";
import { GroupMosaic, Avatar } from "./identity";
import { ReviewLink, updateReview, useReview } from "./review";
import { type Destination, useDestination } from "./destination";
import { DeliveryLine } from "./delivery";
import { Slip } from "./slip";
import { Unavailable } from "./common";

export function FeedHeader(props: Destination) {
  const { group, allowed, data, base, owned } = useDestination(props);
  if (!group || !allowed)
    return <Unavailable home={owned[0] && "/printers/" + owned[0].id + "/console"} />;
  const person =
    props.personId && Object.hasOwn(people, props.personId)
      ? people[props.personId as keyof typeof people]
      : undefined;
  return (
    <PageHeader
      icon={
        person ? <Avatar name={person} /> : <GroupMosaic group={group} printers={data.printers} />
      }
      title={person ?? group.name}
      subtitle={
        person
          ? "Addressed slips · " + group.name
          : group.printerIds.length + " printers · Group print feed"
      }
      action={
        <ReviewLink className="button" aria-label="Group settings" href={base + "/settings"}>
          <Settings2 size={18} />
        </ReviewLink>
      }
    />
  );
}
export function FeedItem({ entry }: { entry: FeedEntry }) {
  const { data, scenario } = useReview();
  if (entry.event) return <p className="join-line text-meta">{entry.event}</p>;
  return (
    <article className="feed-item">
      <Slip
        document={entry.document}
        printer={data.printers.find((p) => p.id === entry.document.printerId)}
      />
      <div className="stack compact">
        <p>
          <strong>{data.profiles[entry.author]?.name ?? people[entry.author]}</strong>{" "}
          {entry.action}
        </p>
        <p className="text-meta">
          {feedTime(entry.created)}
          {entry.deadline && " · Replies until " + clockTime(entry.deadline)}
        </p>
        <div className="delivery-list">
          {entry.deliveries.map((d) => {
            const printer = data.printers.find((p) => p.id === d.printerId)!;
            const state =
              scenario === "offline" && printer.id === "lantern"
                ? "offline"
                : scenario === "quiet" && printer.id === "fig"
                  ? "held"
                  : d.state;
            return (
              <div key={printer.id}>
                <DeliveryLine printer={printer} delivery={{ ...d, state }} />
                {d.documents && (
                  <details className="party-strips">
                    <summary>View party strips</summary>
                    {d.documents.map((doc, i) => (
                      <Slip key={i} document={doc} />
                    ))}
                  </details>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </article>
  );
}
export function FeedHistory(props: Destination) {
  const { group, data, viewer, owned, allowed } = useDestination(props);
  if (!group || !allowed) return null;
  const feed = getGroupFeed(
    data.feed,
    group,
    viewer,
    owned,
    props.personId as keyof typeof people | undefined,
  );
  return (
    <div className="content feed-history" tabIndex={0} role="region" aria-label="Print history">
      <h2>{props.personId ? "Addressed slips" : "Recent slips"}</h2>
      {feed.length ? (
        feed.map((entry) => <FeedItem key={entry.id} entry={entry} />)
      ) : (
        <p>Your first slip will appear here.</p>
      )}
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
