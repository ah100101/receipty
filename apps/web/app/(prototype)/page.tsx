import { redirect } from "next/navigation";
import { connection } from "next/server";
import { HomeSignIn } from "@/components/printswarm/home-sign-in";
import { Slip } from "@/components/printswarm/slip";
import { prototypeEnabled } from "@/lib/printer-environment";
import { messageDocument } from "@/lib/prototype/print-document";
import styles from "./home.module.css";

const introduction =
  "Print anything with our built-in agent or one you connect via MCP. Link printers with friends and family to send each other slips.";

export const metadata = {
  title: { absolute: "Welcome to Printswarm" },
  description: introduction,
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

  return (
    <main className={styles.home}>
      <div className={styles.welcome}>
        <section className={styles.greeting} aria-labelledby="welcome-title">
          <h1 id="welcome-title">Welcome to Printswarm</h1>
          <p className={styles.intro}>{introduction}</p>
          {prototype ? (
            <HomeSignIn />
          ) : (
            <p className="text-meta">Passkey sign-in is not available on this installation yet.</p>
          )}
          <p className={styles.setup}>
            <strong>New printer?</strong> Follow the printed Wi-Fi instructions, then scan the QR
            code on your claim slip.
          </p>
        </section>
        <figure className={styles.example} aria-label="Example of a printed note">
          <Slip document={exampleNote} printer={{ icon: "pip", color: "blue" }} />
        </figure>
        <footer className="col-span-full text-meta">
          This network is invite-only. We plan to open source Printswarm so you can host your own.
        </footer>
      </div>
    </main>
  );
}
