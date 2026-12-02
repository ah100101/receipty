import { notFound } from "next/navigation";
import { fullModeEnabled } from "@/lib/environment";
import { readReplyDigest, readReplySlip } from "@/lib/household/replies";
import { householdSession } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { PasskeySignIn } from "./household-controls";
import { PaperSlip } from "./paper-slip";
import { DigestShareButton, ReplyForm } from "./reply-controls";
import { timeAgo, timeUntil } from "./screens";

// Pages that a printed code opens. The path names the message. The secret that proves the paper
// stays in the address fragment and travels only with the reply or the share it allows.

type MessageAddress = Promise<{ messageId: string }>;

/** The signed-in person, or null after showing who should sign in. */
async function signedInReader(messageId: string) {
  if (!fullModeEnabled() || !uuidPattern.test(messageId)) notFound();
  const session = await householdSession();
  return session && { userId: session.user.id };
}

export async function ReplyContent({ address }: { address: MessageAddress }) {
  const { messageId } = await address;
  const reader = await signedInReader(messageId);
  if (!reader)
    return (
      <div className="content stack">
        <p>Sign in to reply from this slip.</p>
        <PasskeySignIn staysOnPage />
      </div>
    );
  const slip = await readReplySlip(reader, messageId);
  if (!slip) notFound();
  const { state } = slip;
  return (
    <div className="content stack">
      {state.kind === "open" && (
        <>
          <p className="text-meta">
            From {slip.senderName} · Replies close in {timeUntil(slip.closesAt)}
          </p>
          <PaperSlip document={state.document} printer={null} />
          <ReplyForm messageId={messageId} senderName={slip.senderName} groupName={slip.groupName} />
        </>
      )}
      {state.kind === "replied" && (
        <>
          <h2>You&apos;ve replied to this print.</h2>
          <p>{state.reply}</p>
          <p className="text-meta">Your reply prints for {slip.senderName} when replies close.</p>
        </>
      )}
      {state.kind === "closed" && <h2>Replies to this slip closed {timeAgo(slip.closesAt)}.</h2>}
      {state.kind === "sent-by-reader" && (
        <>
          <h2>You sent this slip.</h2>
          <p>Replies print together on your printer once they close.</p>
        </>
      )}
      {state.kind === "for-someone-else" && (
        <h2>
          This message is for {state.addressedToName}. Only {state.addressedToName} can reply.
        </h2>
      )}
      {state.kind === "not-at-a-destination" && <h2>This slip went to printers you are not part of.</h2>}
    </div>
  );
}

export async function DigestContent({ address }: { address: MessageAddress }) {
  const { messageId } = await address;
  const reader = await signedInReader(messageId);
  if (!reader)
    return (
      <div className="content stack">
        <p>Sign in to open this digest.</p>
        <PasskeySignIn staysOnPage />
      </div>
    );
  const digest = await readReplyDigest(reader, messageId);
  if (!digest) notFound();
  if (digest.kind === "elsewhere")
    return (
      <div className="content stack">
        <p>Open this digest as a member of the sender&apos;s printer.</p>
      </div>
    );
  return (
    <div className="content stack">
      <h2>{digest.original}</h2>
      {digest.replies.map((reply, index) => (
        <p key={index}>
          <strong>{reply.authorName}</strong> · {reply.body}
        </p>
      ))}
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
