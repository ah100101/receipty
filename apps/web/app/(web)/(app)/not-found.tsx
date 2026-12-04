import Link from "next/link";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { buttonVariants } from "@/components/ui/button";

export default function MissingAppPage() {
  return (
    <Workspace>
      <PageHeader title="Page unavailable" />
      <div className="content stack">
        <p>This page is no longer available, or you don’t have access to it.</p>
        <div className="actions">
          <Link className={buttonVariants({ variant: "outline" })} href="/">
            Back to Receipty
          </Link>
        </div>
      </div>
    </Workspace>
  );
}
