import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { PasskeySignIn } from "@/components/household/household-controls";
import { virtualPrintersEnabled } from "@/lib/environment";
import { householdSession } from "@/lib/household/session";

export default function Setup() {
  return (
    <main className="household-screen stack">
      <h1>Printswarm</h1>
      <Suspense fallback={null}>
        <VisitorLinks />
      </Suspense>
      <h2>Set up your printer</h2>
      <p>
        Connect the receipt printer to the bridge’s USB host port. Power the printer and bridge,
        then scan the Wi-Fi code on the setup slip.
      </p>
      <details>
        <summary>Flashing a new board?</summary>
        <p>From the repository root, connect the supported ESP32-S3 board by UART and run:</p>
        <pre>uv run scripts/flash.py</pre>
      </details>
    </main>
  );
}

/** Links that depend on the visitor and this deployment's settings, read at request time. */
async function VisitorLinks() {
  await connection();
  return (
    <>
      {virtualPrintersEnabled() && (
        <p>
          <a href="/dev/printers">Open virtual printers</a>
        </p>
      )}
      {(await householdSession()) ? <Link href="/account">Your printers</Link> : <PasskeySignIn />}
    </>
  );
}
