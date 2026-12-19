import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { readSlipPage } from "@/lib/household/slip-pages";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { ClockTime } from "./clock-time";
import { PrinterName } from "./identity";
import { PasskeySignIn } from "./household-controls";

/** What a slip's code opens: its hidden messages and full-size photos, for people who can see the slip. */
export async function SlipPageContent({ address }: { address: Promise<{ slipId: string }> }) {
  const { slipId } = await address;
  if (!isUuid(slipId)) notFound();
  const session = await householdSession();
  if (!session)
    return (
      <div className="content stack">
        <h2>Sign in to open this receipt.</h2>
        <PasskeySignIn staysOnPage />
      </div>
    );
  const slip = await readSlipPage({ userId: session.user.id }, slipId);
  if (!slip)
    return (
      <div className="content stack">
        <h2>This receipt isn’t yours to open.</h2>
        <p>Its code opens only for people who can see the receipt in Receipty.</p>
      </div>
    );
  const fileDate = (slip.printedAt ?? slip.submittedAt).toISOString().slice(0, 10);
  return (
    <div className="content stack">
      <p className="text-meta">
        {slip.printedAt ? (
          <>
            Printed on <PrinterName name={slip.printerName} /> · <ClockTime instant={slip.printedAt} form="feed" />
          </>
        ) : (
          <>
            Queued for <PrinterName name={slip.printerName} /> · <ClockTime instant={slip.submittedAt} form="feed" />
          </>
        )}
      </p>
      {slip.photos.map((photo) =>
        photo.kept ? (
          <section key={photo.mediaId} className="stack slip-photo">
            <img src={`/s/${slipId}/photos/${photo.mediaId}`} width={576} height={768} alt={photo.description} />
            <a
              className={buttonVariants({ variant: "default" })}
              href={`/s/${slipId}/photos/${photo.mediaId}`}
              download={`receipty-${fileDate}.jpg`}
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
