"use client";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";

// Catches a failure outside a page's own frame, such as the navigation around app pages, and shows in
// place of that frame. The server's message stays in its logs, so the page names no cause it cannot show.
export default function FrameError({ retry }: { error: unknown; retry: () => void }) {
  const [retrying, startRetry] = useTransition();
  return (
    <main className="missing stack">
      <h1>This page did not load</h1>
      <p>Receipty hit a problem while showing it. Load it again.</p>
      <div className="actions">
        <Button pending={retrying} onClick={() => startRetry(retry)}>
          Load again
        </Button>
      </div>
    </main>
  );
}
