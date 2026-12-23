import { notFound } from "next/navigation";
import { fullModeEnabled } from "@/lib/environment";
import { readReplyDigest, readReplySlip } from "@/lib/household/replies";
import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { ClockTime } from "./clock-time";
import { Disclosure } from "./disclosure";
import { PasskeySignIn } from "./household-controls";
import { PaperSlip } from "./paper-slip";
import { DigestShareButton, ReplyForm } from "./reply-controls";

// Pages that a printed code opens. The path names the message. The secret that proves the paper
// stays in the address fragment and travels only with the reply or the share it allows.

type MessageAddress = Promise<{ messageId: string }>;

/** The signed-in person, or null after showing who should sign in. */
async function signedInReader(messageId: string) {
  if (!fullModeEnabled() || !isUuid(messageId)) notFound();
  const session = await householdSession();
  return session && { userId: session.user.id };
}

export async function ReplyContent({ address }: { address: MessageAddress }) {
  const { messageId } = await address;
  const reader = await signedInReader(messageId);
  if (!reader)
    return (
      <div className="content stack">
        <h2>Sign in to reply from this receipt.</h2>
        <PasskeySignIn staysOnPage />
      </div>
    );
  const slip = await readReplySlip(reader, messageId);
  if (!slip) notFound();
  const { state } = slip;
  return (
    <div className="content stack">
      {"document" in state && (
        <>
          <p className="text-meta">
            From {slip.senderName}
            {state.kind === "open" && (
              <>
                {" · "}
                <span className="deadline">
                  Replies until <ClockTime instant={slip.closesAt} form="deadline" />
                </span>
              </>
            )}
          </p>
          <Disclosure title="Original receipt">
            <PaperSlip document={state.document} printer={null} slipJobId={state.slipJobId} />
          </Disclosure>
        </>
      )}
      {state.kind === "open" && <ReplyForm messageId={messageId} senderName={slip.senderName} groupName={slip.groupName} />}
      {state.kind === "replied" && (
        <section className="stack">
          <h2>You’ve already replied to this print.</h2>
          <p>{state.reply}</p>
        </section>
      )}
      {state.kind === "closed" && (
        <h2>
          This receipt’s replies closed at <ClockTime instant={slip.closesAt} form="deadline" />.
        </h2>
      )}
      {state.kind === "sent-by-reader" && (
        <section className="stack">
          <h2>You sent this receipt.</h2>
          <p>Replies print together on your printer once they close.</p>
        </section>
      )}
      {state.kind === "for-someone-else" && (
        <h2>
          This message is for {state.addressedToName}. Only {state.addressedToName} can reply.
        </h2>
      )}
      {state.kind === "not-at-a-destination" && (
        <h2>This receipt went to printers you are not part of. Only people at those printers can reply.</h2>
      )}
    </div>
  );
}

export async function DigestContent({ address }: { address: MessageAddress }) {
  const { messageId } = await address;
  const reader = await signedInReader(messageId);
  if (!reader)
    return (
      <div className="content stack">
        <h2>Sign in to open this digest.</h2>
        <PasskeySignIn staysOnPage />
      </div>
    );
  const digest = await readReplyDigest(reader, messageId);
  if (!digest) notFound();
  if (digest.kind === "elsewhere")
    return (
      <div className="content stack">
        <h2>Open this digest as a member of the sender’s printer.</h2>
      </div>
    );
  return (
    <div className="content stack">
      <PaperSlip document={digest.document} printer={null} />
      {digest.shared ? (
        <p role="status">Shared with {digest.groupName}</p>
      ) : digest.readerIsSender ? (
        <DigestShareButton messageId={messageId} groupName={digest.groupName} />
      ) : (
        <p className="text-meta">Only {digest.senderName} can share these replies.</p>
      )}
    </div>
  );
}
