import { PasskeySignIn } from "@/components/household/household-controls";
import { householdSession } from "@/lib/household/session";
import Link from "next/link";
import { connection } from "next/server";
import { prototypeEnabled, virtualPrintersEnabled } from "@/lib/environment";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export default async function Setup({ searchParams }: PageProps<"/setup">) {
  await connection();
  const serviceMode =
    process.env.PRINTSWARM_MODE === "service" || (await searchParams).mode === "service";
  return (
    <main className="household-screen stack">
      <h1>Printswarm</h1>
      {virtualPrintersEnabled() && (
        <p>
          <a href="/dev/printers">Open virtual printers</a>
        </p>
      )}
      {prototypeEnabled() && (
        <p>
          <a href={serviceMode ? "/printers/pip/console?mode=service" : "/"}>
            {serviceMode ? "Open printer console" : "Open Printswarm"}
          </a>
        </p>
      )}
      {!prototypeEnabled() && ((await householdSession()) ? <Link href="/account">Your printers</Link> : <PasskeySignIn />)}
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
