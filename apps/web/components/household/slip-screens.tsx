import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { readSlipPage } from "@/lib/household/slip-pages";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { ClockTime } from "./clock-time";
import { PasskeySignIn } from "./household-controls";

/** What a slip's code opens: its hidden messages and full-size photos, for people who can see the slip. */
export async function SlipPageContent({ address }: { address: Promise<{ slipId: string }> }) {
  const { slipId } = await address;
  if (!isUuid(slipId)) notFound();
  const session = await householdSession();
  if (!session)
    return (
      <div className="content stack">
        <h2>Sign in to open this slip.</h2>
        <PasskeySignIn staysOnPage />
      </div>
    );
  const slip = await readSlipPage({ userId: session.user.id }, slipId);
  if (!slip)
    return (
      <div className="content stack">
        <h2>This slip isn’t yours to open.</h2>
        <p>Its code opens only for people who can see the slip in Receipty.</p>
      </div>
    );
  return (
    <div className="content stack">
      <p className="text-meta">
        Printed on{" "}
        <span className="font-printer" translate="no">
          {slip.printerName}
        </span>{" "}
        · <ClockTime instant={slip.printedAt} form="feed" />
      </p>
      {slip.photos.map((photo) =>
        photo.kept ? (
          <section key={photo.mediaId} className="stack slip-photo">
            <img src={`/s/${slipId}/photos/${photo.mediaId}`} alt={photo.description} />
            <a
              className={buttonVariants({ variant: "default" })}
              href={`/s/${slipId}/photos/${photo.mediaId}`}
              download={`receipty-${slip.printedAt.toISOString().slice(0, 10)}.jpg`}
            >
              <Download aria-hidden="true" />
              Download full size
            </a>
          </section>
        ) : (
          <p key={photo.mediaId}>The full-size photo was kept for 30 days, and those days are up.</p>
        ),
      )}
      {slip.hiddenMessages.map((hidden, index) => (
        <section key={index} className="stack">
          <h2>{hidden.label}</h2>
          <p className="hidden-message">{hidden.message}</p>
        </section>
      ))}
    </div>
  );
}
