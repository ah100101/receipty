"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, Workspace } from "./shell-parts";
import { Unavailable } from "./common";
import { Slip } from "./slip";
import { ReviewLink, reviewHref, useReview, updateReview } from "./review";
import { submitSlip } from "./destination";
import { readImage } from "./image-file";
import { clockTime, keepsakeAge } from "@/lib/prototype/data";
import { day, hour, people, PROTOTYPE_NOW } from "@/lib/prototype/fixtures";
import type { PrintDocument } from "@/lib/prototype/print-document";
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
  const preview = visible ? (
    <>
      <h2>Original slip</h2>
      <Slip document={entry.document} />
    </>
  ) : undefined;
  return (
    <Workspace rail={preview}>
      <PageHeader
        title="Reply from the paper"
        subtitle={
          visible
            ? "From " + people[entry.author] + " · Replies until " + clockTime(entry.deadline!)
            : "Paper reply"
        }
      />
      <div className="content">
        {visible && (
          <div className="compact-details">
            <Slip document={entry.document} />
          </div>
        )}
        {reason ? (
          <section className="card stack">
            <h2>{reason}</h2>
            {scenario === "guest" && (
              <ReviewLink
                className="button primary"
                href={reviewHref("/reply/" + messageCode, query, { scenario: "normal" })}
              >
                Sign in as {name}
              </ReviewLink>
            )}
          </section>
        ) : (
          <form
            className="card stack"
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
    <Workspace
      rail={
        <>
          <h2>Printed digest</h2>
          <Slip document={entry.document} />
        </>
      }
    >
      <PageHeader title="Reply digest" subtitle="Supper together · 2 replies" />
      <div className="content">
        <div className="compact-details">
          <Slip document={entry.document} />
        </div>
        <section className="card stack">
          <h2>Who’s coming to supper?</h2>
          <p>
            <strong>Jane</strong> · I’ll bring the salad.
          </p>
          <p>
            <strong>Riley</strong> · Save me a seat.
          </p>
          <p className="text-meta">
            Printed at the sender’s printer. Sharing prints a copy for each group printer.
          </p>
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
                updateReview((s) => ({ ...s, sharedDigests: [...s.sharedDigests, digestCode] }));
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
async function downloadStrip(doc: PrintDocument) {
  const photos = doc.elements.filter((e) => e.type === "photo");
  const canvas = document.createElement("canvas");
  canvas.width = 576;
  canvas.height = 104 + photos.length * 416;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare the download.");
  const theme = getComputedStyle(document.body);
  context.fillStyle = theme.getPropertyValue("--slip");
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = theme.getPropertyValue("--ink");
  context.font = "24px monospace";
  context.fillText(doc.title, 24, 45);
  for (const [index, photo] of photos.entries()) {
    const y = 72 + index * 416;
    if (photo.src) {
      const image = new Image();
      image.src = photo.src;
      await image.decode();
      context.drawImage(image, 24, y, 528, 396);
    } else {
      context.fillStyle = theme.getPropertyValue("--paper-deep");
      context.fillRect(24, y, 528, 396);
      context.fillStyle = theme.getPropertyValue("--ink");
      context.fillText(photo.description, 44, y + 192);
    }
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not export the photos."))),
      "image/png",
    ),
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "printswarm-keepsake.png";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Keepsake({ keepsakeCode }: { keepsakeCode: string }) {
  const { data, scenario, viewer, owned, mode, query, name } = useReview();
  const [error, setError] = useState("");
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
    <Workspace
      rail={
        !blocked && (
          <>
            <h2>Booth strip</h2>
            <Slip document={doc} />
          </>
        )
      }
    >
      <PageHeader title="Booth keepsake" subtitle="Photos from the paper strip" />
      <div className="content">
        {blocked ? (
          <div className="card stack">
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
          <>
            <div className="card stack">
              <h2>{doc.title}</h2>
              <div className="keepsake-photos">
                {doc.elements
                  .filter((e) => e.type === "photo")
                  .map((f, i) =>
                    f.src ? (
                      <img key={i} alt={f.description} width="320" height="240" src={f.src} />
                    ) : (
                      <div key={i} className="frame-placeholder">
                        {f.description}
                      </div>
                    ),
                  )}
              </div>
              {media?.clips.map((src, i) => (
                <video
                  key={src}
                  controls
                  playsInline
                  muted
                  src={src}
                  aria-label={"Motion for frame " + (i + 1)}
                />
              ))}
              <p className="text-meta">
                {age < 48 * hour
                  ? "The printed code opens these photos for 48 hours."
                  : "Signed in with access to this destination."}
              </p>
              <Button
                onClick={async () => {
                  try {
                    await downloadStrip(doc);
                  } catch (reason) {
                    setError(String(reason));
                  }
                }}
              >
                Download photos
              </Button>
              {error && <p role="alert">{error}</p>}
            </div>
          </>
        )}
      </div>
    </Workspace>
  );
}
