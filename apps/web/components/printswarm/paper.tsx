"use client";
import { PageHeader, Workspace } from "./shell-parts";
import { Unavailable } from "./common";
import { ReviewLink, reviewHref, useReview } from "./review";
import { keepsakeAge } from "@/lib/prototype/data";
import { day, hour } from "@/lib/prototype/fixtures";
import { BoothKeepsake } from "./booth-keepsake";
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
