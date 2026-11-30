"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { claimKeepsakeAccessAction, deleteKeepsakeAction } from "@/lib/booth/booth-actions";

/**
 * Opens a keepsake for someone holding the strip. The code's secret is in the address fragment,
 * which the browser never sends, so this page passes it on once to get a cookie for this keepsake.
 */
export function KeepsakeGuestGate({ keepsakeId }: { keepsakeId: string }) {
  const router = useRouter();
  const [state, setState] = useState<"opening" | "no-code" | "refused">("opening");
  useEffect(() => {
    const secret = window.location.hash.slice(1);
    if (!/^[\w-]{43}$/.test(secret)) {
      setState("no-code");
      return;
    }
    claimKeepsakeAccessAction(keepsakeId, secret).then((opened) => {
      if (opened) router.refresh();
      else setState("refused");
    });
  }, [keepsakeId, router]);
  if (state === "opening") return <p className="text-meta">Opening the photos…</p>;
  return <p>{state === "no-code" ? "Scan the code on the strip to open the photos." : "This code no longer opens the photos."}</p>;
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
