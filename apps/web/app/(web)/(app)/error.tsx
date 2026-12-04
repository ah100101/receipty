"use client";
import Link from "next/link";
import { useTransition } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { Button, buttonVariants } from "@/components/ui/button";

// A page that fails while it loads keeps the navigation around it, says so, and offers to load it again.
// The server's message stays in its logs, so the page names no cause it cannot show.
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  const [retrying, startRetry] = useTransition();
  return (
    <Workspace>
      <PageHeader title="This page did not load" />
      <div className="content stack">
        <p>Receipty hit a problem while showing it. Load it again, or start from your printers.</p>
        <div className="actions">
          <Button pending={retrying} onClick={() => startRetry(retry)}>
            Load again
          </Button>
          <Link className={buttonVariants({ variant: "outline" })} href="/">
            Your printers
          </Link>
        </div>
      </div>
    </Workspace>
  );
}
