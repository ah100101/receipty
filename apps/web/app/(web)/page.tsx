import { PasskeySignIn } from "@/components/household/household-controls";
import { signInDestination } from "@/lib/household/actions";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ArrowUpRight } from "lucide-react";
import { HomeSignIn } from "@/components/printswarm/home-sign-in";
import { Slip } from "@/components/printswarm/slip";
import { prototypeEnabled } from "@/lib/environment";
import { messageDocument } from "@/lib/prototype/print-document";
import styles from "./home.module.css";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = {
  title: { absolute: "Welcome to Printswarm" },
  description:
    "An open-source project for printing with agents and sending paper slips to friends and family.",
};

const exampleNote = messageDocument(
  "From Nell",
  "To the kitchen",
  "sample-kitchen",
  "Pancakes on Sunday?\nI’ll put the coffee on at ten.",
);

export default async function Home({ searchParams }: PageProps<"/">) {
  await connection();
  const prototype = prototypeEnabled();
  const mode = process.env.PRINTSWARM_MODE ?? (prototype ? "full" : "service");
  if (mode !== "full") redirect("/setup");
  if (prototype && (await searchParams).mode === "service") redirect("/setup?mode=service");

  if (!prototype) {
    const destination = await signInDestination();
    if (destination !== "/") redirect(destination);
  }

  return (
    <main className={styles.home}>
      <div className={styles.welcome}>
        <section className={styles.greeting} aria-labelledby="welcome-title">
          <h1 id="welcome-title">Welcome to Printswarm</h1>
          <p>
            Print anything with our built-in agent or one you connect via MCP. Link receipt
            printers with friends and family to send each other slips.
          </p>
          <p className={styles.project}>
            Printswarm is open source. Host your own network or join this one by invitation.
          </p>
          <div className={styles.actions}>
            {prototype ? (
              <HomeSignIn />
            ) : (
              <PasskeySignIn />
            )}
            <a className={styles.projectLink} href="https://github.com/ah100101/printswarm#readme">
              Read more on GitHub <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
          <p className={styles.setup}>
            <strong>New printer?</strong> Follow the printed Wi-Fi instructions, then scan the QR
            code on your claim slip.
          </p>
        </section>
        <figure className={styles.example} aria-label="Example of a printed note">
          <Slip document={exampleNote} printer={{ icon: "pip", color: "blue" }} />
        </figure>
      </div>
    </main>
  );
}
