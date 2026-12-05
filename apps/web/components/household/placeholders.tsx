import { Message, MessageContent } from "@/components/ui/message";

// The blocks a skeleton is made of. They stay still and are never slip-shaped: docs/design.md, "Loading".

/**
 * Stands in for words still on their way, such as a name, inside the element that will hold them, so
 * the line keeps its height. `width` is about as wide as the words usually are.
 */
export function TextPlaceholder({ width }: { width: string }) {
  return <span className="placeholder text-placeholder" style={{ width }} aria-hidden="true" />;
}

/** A printer tile, avatar or group mosaic still on its way: a block of the same size and shape. */
export function IdentityPlaceholder({
  kind,
  size,
}: {
  kind: "printer-tile" | "avatar" | "mosaic";
  size?: 20 | 24 | 28 | 40 | 96;
}) {
  return <span className={kind + " placeholder"} data-size={size} aria-hidden="true" />;
}

const transcriptSkeletonTurns = [
  { personWidth: "min(100%, 16rem)", replyWidths: ["min(100%, 34rem)", "min(100%, 28rem)", "min(100%, 14rem)"] },
  { personWidth: "min(100%, 11rem)", replyWidths: ["min(100%, 30rem)", "min(100%, 20rem)"] },
] as const;

/**
 * Typical conversation exchange shown inside `.agent-messages` while a chat streams in or resumes.
 * Lives here (not in `skeletons.tsx`) so the client chat bundle stays small.
 */
export function ChatTranscriptSkeleton() {
  return (
    <div className="chat-transcript-skeleton" aria-hidden="true">
      {transcriptSkeletonTurns.map((turn, turnIndex) => (
        <div key={turnIndex} className="chat-transcript-skeleton-turn">
          <Message align="end">
            <IdentityPlaceholder kind="avatar" />
            <MessageContent>
              <span className="placeholder chat-bubble-placeholder" style={{ width: turn.personWidth }} />
            </MessageContent>
          </Message>
          <Message align="start">
            <IdentityPlaceholder kind="printer-tile" size={28} />
            <MessageContent className="chat-skeleton-lines">
              {turn.replyWidths.map((width, lineIndex) => (
                <span key={lineIndex} className="placeholder chat-line-placeholder" style={{ width }} />
              ))}
            </MessageContent>
          </Message>
        </div>
      ))}
    </div>
  );
}
