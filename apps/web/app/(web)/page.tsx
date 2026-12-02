import { PasskeySignIn } from "@/components/household/household-controls";
import { signInDestination } from "@/lib/household/actions";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ArrowUpRight } from "lucide-react";
import { PaperSlip } from "@/components/household/paper-slip";
import { fullModeEnabled, virtualPrintersEnabled } from "@/lib/environment";
import type { PrintDocument } from "@/lib/print/document";
import styles from "./home.module.css";

// This page decides where a visitor belongs before showing anything: signed-in people go to their
// printers. A redirect is only a real HTTP redirect when it happens before streaming starts, so the
// page is allowed to block.
// See: https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/instant
export const instant = false;

export const metadata = {
  title: { absolute: "Welcome to Receipty" },
  description:
    "An open-source project for printing with agents and sending paper slips to friends and family.",
};

const exampleNote: PrintDocument = {
  version: 1,
  theme: "message",
  elements: [
    { type: "heading", text: "From Nell" },
    { type: "caption", text: "To the kitchen" },
    { type: "divider" },
    { type: "text", text: "Pancakes on Sunday?\nI’ll put the coffee on at ten." },
  ],
};

export default async function Home() {
  await connection();
  const destination = await signInDestination();
  if (destination !== "/") redirect(destination);
  // Service mode has no built-in agent and no slips between people.
  const fullMode = fullModeEnabled();

  return (
    <main className={styles.home}>
      <div className={styles.welcome}>
        <section className={styles.greeting} aria-labelledby="welcome-title">
          <h1 id="welcome-title">Welcome to Receipty</h1>
          {fullMode ? (
            <p>
              Print anything with our built-in agent or one you connect via MCP. Link receipt
              printers with friends and family to send each other slips.
            </p>
          ) : (
            <p>Print anything from an agent you connect via MCP, or from your own scripts.</p>
          )}
          <p className={styles.project}>
            Receipty is open source. Host your own network or join this one by invitation.
          </p>
          <div className={styles.actions}>
            <PasskeySignIn />
            <a className={styles.projectLink} href="https://github.com/ah100101/receipty#readme">
              Read more on GitHub <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
          <p className={styles.setup}>
            <strong>New printer?</strong> Follow the printed Wi-Fi instructions, then scan the QR
            code on your claim slip.
          </p>
          {virtualPrintersEnabled() && (
            <p className={styles.setup}>
              <strong>No board?</strong>{" "}
              <a className="text-link" href="/dev/printers">
                Open virtual printers
              </a>{" "}
              to claim one in this browser.
            </p>
          )}
        </section>
        <figure className={styles.example} aria-label="Example of a printed note">
          <PaperSlip document={exampleNote} printer={{ icon: "pip", color: "blue" }} />
        </figure>
      </div>
    </main>
  );
}
