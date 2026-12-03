"use client";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { claimKeepsakeAccessAction, deleteKeepsakeAction } from "@/lib/booth/booth-actions";
import { KeepsakeSkeleton } from "./booth-keepsake";
import { useOperation } from "./use-operation";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";

// The address fragment does not change while this page is open.
const subscribeToNothing = () => () => {};

/**
 * Opens a keepsake for someone holding the strip. The code's secret is in the address fragment,
 * which the browser never sends, so this page passes it on once to get a cookie for this keepsake.
 * The keepsake's skeleton stands in while the code opens it. `otherwise` shows when there is no code
 * or it no longer works.
 */
export function KeepsakeGuestGate({ keepsakeId, otherwise }: { keepsakeId: string; otherwise: ReactNode }) {
  const secret = useSyncExternalStore(subscribeToNothing, () => window.location.hash.slice(1), () => null);
  const hasCode = hasRandomSecretShape(secret);
  const [refused, setRefused] = useState(false);
  const [failure, setFailure] = useState("");
  useEffect(() => {
    if (!hasCode || !secret) return;
    // The action sets this keepsake's cookie, and Next then sends the page again with the photos in the same response.
    claimKeepsakeAccessAction(keepsakeId, secret)
      .then((opened) => {
        if (!opened) setRefused(true);
      })
      .catch((error: unknown) => {
        setFailure(error instanceof Error ? error.message : "The photos could not be opened. Reload the page to try again.");
      });
  }, [hasCode, keepsakeId, secret]);
  if (failure)
    return (
      <p className="error" role="alert">
        {failure}
      </p>
    );
  if (secret === null || (hasCode && !refused)) return <KeepsakeSkeleton />;
  return (
    <>
      <p>{refused ? "This code no longer opens the photos." : "Scan the code on the strip to open the photos."}</p>
      {otherwise}
    </>
  );
}

/** Lets the person who took the photos delete them for everyone, after one confirmation. */
export function DeleteKeepsakeButton({ keepsakeId }: { keepsakeId: string }) {
  const [confirming, setConfirming] = useState(false);
  const { pending, run, feedback } = useOperation();
  if (!confirming)
    return (
      <Button variant="ghost" onClick={() => setConfirming(true)}>
        Delete these photos
      </Button>
    );
  return (
    <div className="stack compact">
      <p>Delete the photos and clips for everyone? Strips already printed stay on paper. This cannot be undone.</p>
      <div className="actions">
        <Button
          variant="destructive"
          pending={pending}
          onClick={() =>
            run(async () => {
              if (!(await deleteKeepsakeAction(keepsakeId))) throw new Error("These photos are already deleted, or you were signed out. Reload the page.");
            })
          }
        >
          Delete photos
        </Button>
        <Button variant="ghost" disabled={pending} onClick={() => setConfirming(false)}>
          Keep them
        </Button>
      </div>
      {feedback}
    </div>
  );
}
