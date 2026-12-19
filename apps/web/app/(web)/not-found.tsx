import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function MissingPage() {
  return (
    <main className="missing stack">
      <h1>Page unavailable</h1>
      <p>This page is no longer available, or the address may be wrong.</p>
      <div className="actions">
        <Link className={buttonVariants({ variant: "outline" })} href="/">
          Back to Receipty
        </Link>
      </div>
    </main>
  );
}
