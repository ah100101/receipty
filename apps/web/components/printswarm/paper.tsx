"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Disclosure } from "./disclosure";
import { PageHeader, Workspace } from "./shell-parts";
import { Unavailable } from "./common";
import { Slip } from "./slip";
import { ReviewLink, reviewHref, useReview, updateReview } from "./review";
import { submitSlip } from "./destination";
import { readImage } from "./image-file";
import { clockTime, keepsakeAge } from "@/lib/prototype/data";
import { day, hour, people, PROTOTYPE_NOW } from "@/lib/prototype/fixtures";
import { BoothKeepsake } from "./booth-keepsake";
export function Reply({ messageCode }: { messageCode: string }) {
  const { viewer, scenario, name, data, owned, query, mode } = useReview();
  const [text, setText] = useState("");
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const entry = data.feed.find((e) => e.id === messageCode && e.deadline !== undefined);
  if (!entry || mode === "service")
    return <Unavailable message="This reply slip is unavailable." />;
  const group = data.groups.find((g) => g.id === entry.groupId);
  const accountKey = (data.freshAccounts.includes(viewer) ? "new/" : "") + viewer;
  const key = messageCode + "/" + accountKey;
  const someoneElse = entry.personId && entry.personId !== viewer;
  const eligible =
    (entry.eligibleAccounts
      ? entry.eligibleAccounts.includes(accountKey)
      : entry.eligible?.includes(viewer) && !data.freshAccounts.includes(viewer)) &&
    owned.some(
      (p) => group?.printerIds.includes(p.id) && entry.deliveries.some((d) => d.printerId === p.id),
    );
  const reason =
    scenario === "guest"
      ? "Sign in to reply from this slip."
      : someoneElse
        ? "This message is for " +
          people[entry.personId!] +
          ". Only " +
          people[entry.personId!] +
          " can reply."
        : data.replies[key] || scenario === "already-replied"
          ? "You’ve already replied to this print."
          : entry.deadline! <= PROTOTYPE_NOW
            ? "This slip’s replies closed at " + clockTime(entry.deadline!) + "."
            : !eligible
              ? "This slip was sent before you had access to this destination."
              : undefined;
  const visible = !someoneElse && scenario !== "guest" && (eligible || entry.author === viewer);
  return (
    <Workspace>
      <PageHeader title="Reply" />
      <div className="content">
        {visible && (
          <p className="text-meta">
            From {people[entry.author]} · Replies until {clockTime(entry.deadline!)}
          </p>
        )}
        {visible && (
          <Disclosure title="Original slip">
            <Slip document={entry.document} />
          </Disclosure>
        )}
        {reason ? (
          <section className="stack">
            <h2>{reason}</h2>
            {scenario === "guest" && (
              <ReviewLink
                className="button primary"
                href={reviewHref("/reply/" + messageCode, query, {
                  scenario: "normal",
                })}
              >
                Sign in as {name}
              </ReviewLink>
            )}
          </section>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim() && !image) {
                setError("Add a message or a photo to reply.");
                return;
              }
              updateReview((s) =>
                s.replies[key]
                  ? s
                  : {
                      ...s,
                      replies: {
                        ...s.replies,
                        [key]: { text: text.trim(), image, author: viewer },
                      },
                    },
              );
            }}
          >
            <label className="field">
              Your reply
              <Textarea
                name="reply"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write your reply…"
              />
            </label>
            <label className="field">
              Photo (optional)
              <Input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file)
                    try {
                      setImage(await readImage(file));
                    } catch (reason) {
                      setError(String(reason));
                    }
                }}
              />
            </label>
            <p className="text-meta">
              Your final reply prints with your name. The sender may share the digest with the
              group.
            </p>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <Button type="submit">Send reply</Button>
          </form>
        )}
      </div>
    </Workspace>
  );
}
export function Digest({ digestCode }: { digestCode: string }) {
  const { data, viewer, owned, scenario, mode } = useReview();
  const entry = data.feed.find((e) => e.id === "supper");
  if (digestCode !== "supper" || !entry || mode === "service")
    return <Unavailable message="No digest was printed for this slip." />;
  if (scenario === "guest" || !owned.some((p) => p.id === entry.document.printerId))
    return <Unavailable message="Open this digest as a member of the sender’s printer." />;
  const shared = data.sharedDigests.includes(digestCode);
  return (
    <Workspace>
      <PageHeader title="Reply digest" />
      <div className="content">
        <section className="stack">
          <h2>Who’s coming to supper?</h2>
          <p>
            <strong>Jane</strong> · I’ll bring the salad.
          </p>
          <p>
            <strong>Riley</strong> · Save me a seat.
          </p>
          <p className="text-meta">Sharing prints one copy at each group printer.</p>
          {shared ? (
            <p role="status">Shared with Friday Friends</p>
          ) : (
            <Button
              onClick={() => {
                const group = data.groups.find((g) => g.id === entry.groupId)!;
                if (!group.printerIds.some((id) => owned.some((p) => p.id === id))) return;
                submitSlip({
                  id: "send-digest-" + digestCode,
                  document: entry.document,
                  destinations: group.printerIds,
                  viewer,
                  scenario,
                  groupId: group.id,
                  action: "shared a reply digest",
                });
                updateReview((s) => ({
                  ...s,
                  sharedDigests: [...s.sharedDigests, digestCode],
                }));
              }}
            >
              Share with Friday Friends
            </Button>
          )}
        </section>
      </div>
    </Workspace>
  );
}
export function Keepsake({ keepsakeCode }: { keepsakeCode: string }) {
  const { data, scenario, viewer, owned, mode, query, name } = useReview();
  const media = data.media[keepsakeCode];
  const doc =
    data.captures[keepsakeCode] ??
    (keepsakeCode === "kitchen" ? data.feed.find((e) => e.id === "booth")?.document : undefined);
  if (!doc || mode === "service") return <Unavailable message="This keepsake is unavailable." />;
  const age = keepsakeAge(scenario);
  const signedIn = scenario !== "guest" && scenario !== "late-keepsake";
  const group = data.groups.find((g) => g.id === (media?.groupId ?? "friday-friends"));
  const member = media?.personId
    ? media.personId === viewer
    : media && !media.groupId
      ? owned.some((p) => p.id === media.printerId)
      : owned.some((p) => group?.printerIds.includes(p.id));
  const restricted = !!media?.personId || age >= 48 * hour;
  const expired = age >= 30 * day;
  const blocked = expired
    ? "This keepsake expired after 30 days."
    : restricted && !signedIn
      ? "Sign in to open this keepsake."
      : restricted && !member
        ? "This keepsake belongs to another destination."
        : undefined;
  return (
    <Workspace>
      <PageHeader title="Booth keepsake" />
      <div className="content">
        {blocked ? (
          <div className="stack">
            <p>{blocked}</p>
            {!expired && !signedIn && (
              <ReviewLink
                className="button"
                href={reviewHref("/keepsake/" + keepsakeCode, query, {
                  scenario: "signed-in-late",
                })}
              >
                Sign in as {name}
              </ReviewLink>
            )}
          </div>
        ) : (
          <BoothKeepsake
            key={keepsakeCode}
            document={doc}
            clips={media?.clips}
            notice={media?.notice}
            access={
              age < 48 * hour
                ? "The printed code opens these photos for 48 hours."
                : "Signed in with access to this destination."
            }
          />
        )}
      </div>
    </Workspace>
  );
}
