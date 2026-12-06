"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { replyToMessageAction, shareReplyDigestAction } from "@/lib/household/message-actions";
import { maximumReplyCharacters } from "@receipty/shared/message-limits";
import { useOperation } from "./use-operation";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";

/** The secret a printed code carries in the address fragment, which the browser never sends on its own. */
function paperSecret(whatItIsFor: string) {
  const secret = window.location.hash.slice(1);
  if (!hasRandomSecretShape(secret)) throw new Error(`Scan the complete code on the ${whatItIsFor}.`);
  return secret;
}

/** A person's one reply to a slip. */
export function ReplyForm({ messageId, senderName, groupName }: { messageId: string; senderName: string; groupName: string }) {
  const replyField = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState("");
  const { pending, error, errorId, run, feedback } = useOperation(replyField);
  return (
    <form
      className="stack"
      // People open this page from a printed slip, so a press can come before the page finishes loading.
      // React holds a press on a form action until then. A plain submit would reload and lose the slip's code.
      action={() =>
        run(async () => {
          if (!body.trim()) throw new Error("Write a reply first.");
          const result = await replyToMessageAction(messageId, paperSecret("receipt to reply"), body);
          if (result.outcome === "refused") throw new Error(result.reason);
        })
      }
    >
      <label className="field">
        Your reply
        <Textarea
          ref={replyField}
          name="reply"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          maxLength={maximumReplyCharacters}
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="Write your reply…"
        />
      </label>
      <p className="text-meta">
        You can reply once. Your reply prints with your name on {senderName}’s printer when replies close, and{" "}
        {senderName} may share it with {groupName}.
      </p>
      <Button type="submit" pending={pending}>
        Send reply
      </Button>
      {feedback}
    </form>
  );
}

/** Prints the digest at every printer in the group. Only its sender sees this. */
export function DigestShareButton({ messageId, groupName }: { messageId: string; groupName: string }) {
  // Chosen once, so pressing again after a lost answer shares nothing new.
  const shareMessageId = useRef<string | null>(null);
  const { pending, run, feedback } = useOperation();
  return (
    <div className="stack">
      <p className="text-meta">Sharing prints one copy at each printer in {groupName}.</p>
      <Button
        pending={pending}
        onClick={() =>
          run(async () => {
            shareMessageId.current ??= crypto.randomUUID();
            const result = await shareReplyDigestAction(messageId, paperSecret("digest to share it"), shareMessageId.current);
            if (result.outcome === "refused") throw new Error(result.reason);
          })
        }
      >
        Share with {groupName}
      </Button>
      {feedback}
    </div>
  );
}
