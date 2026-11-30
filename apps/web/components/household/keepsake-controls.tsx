"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { claimKeepsakeAccessAction, deleteKeepsakeAction } from "@/lib/booth/booth-actions";

// The address fragment does not change while this page is open.
const subscribeToNothing = () => () => {};

/**
 * Opens a keepsake for someone holding the strip. The code's secret is in the address fragment,
 * which the browser never sends, so this page passes it on once to get a cookie for this keepsake.
 */
export function KeepsakeGuestGate({ keepsakeId }: { keepsakeId: string }) {
  const router = useRouter();
  const secret = useSyncExternalStore(subscribeToNothing, () => window.location.hash.slice(1), () => null);
  const hasCode = secret !== null && /^[\w-]{43}$/.test(secret);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (!hasCode || !secret) return;
    claimKeepsakeAccessAction(keepsakeId, secret).then((opened) => {
      if (opened) router.refresh();
      else setRefused(true);
    });
  }, [hasCode, keepsakeId, router, secret]);
  if (secret === null || (hasCode && !refused)) return <p className="text-meta">Opening the photos…</p>;
  return <p>{refused ? "This code no longer opens the photos." : "Scan the code on the strip to open the photos."}</p>;
}

/** Lets the person who took the photos delete them for everyone, after one confirmation. */
export function DeleteKeepsakeButton({ keepsakeId }: { keepsakeId: string }) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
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
          disabled={deleting}
          onClick={async () => {
            setDeleting(true);
            await deleteKeepsakeAction(keepsakeId);
          }}
        >
          Delete photos
        </Button>
        <Button variant="ghost" disabled={deleting} onClick={() => setConfirming(false)}>
          Keep them
        </Button>
      </div>
    </div>
  );
}
