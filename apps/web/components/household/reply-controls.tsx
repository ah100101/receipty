"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { replyToMessageAction, shareReplyDigestAction } from "@/lib/household/message-actions";
import { maximumReplyCharacters } from "@/lib/household/message-limits";
import { useOperation } from "./household-controls";

/** The secret a printed code carries in the address fragment, which the browser never sends on its own. */
function paperSecret(whatItIsFor: string) {
  const secret = window.location.hash.slice(1);
  if (!/^[\w-]{43}$/.test(secret)) throw new Error(`Scan the complete code on the ${whatItIsFor}.`);
  return secret;
}

/** A person's one reply to a slip. */
export function ReplyForm({ messageId, senderName, groupName }: { messageId: string; senderName: string; groupName: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const { pending, run, feedback } = useOperation();
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        run(async () => {
          const result = await replyToMessageAction(messageId, paperSecret("slip to reply"), body);
          if (result.outcome === "refused") throw new Error(result.reason);
          router.refresh();
        });
      }}
    >
      <label className="field">
        Your reply
        <Textarea
          name="reply"
          maxLength={maximumReplyCharacters}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Write your reply…"
        />
      </label>
      <p className="text-meta">
        You can reply once. Your reply prints with your name on {senderName}&apos;s printer when replies close, and{" "}
        {senderName} may share it with {groupName}.
      </p>
      <Button type="submit" disabled={pending || !body.trim()}>
        Send reply
      </Button>
      {feedback}
    </form>
  );
}

/** Prints the digest at every printer in the group. Only its sender sees this. */
export function DigestShareButton({ messageId, groupName }: { messageId: string; groupName: string }) {
  const router = useRouter();
  // Chosen once, so pressing again after a lost answer shares nothing new.
  const shareMessageId = useRef<string | null>(null);
  const { pending, run, feedback } = useOperation();
  return (
    <div className="stack">
      <p className="text-meta">Sharing prints one copy at each printer in {groupName}.</p>
      <Button
        disabled={pending}
        onClick={() =>
          run(async () => {
            shareMessageId.current ??= crypto.randomUUID();
            const result = await shareReplyDigestAction(messageId, paperSecret("digest to share it"), shareMessageId.current);
            if (result.outcome === "refused") throw new Error(result.reason);
            router.refresh();
          })
        }
      >
        Share with {groupName}
      </Button>
      {feedback}
    </div>
  );
}
