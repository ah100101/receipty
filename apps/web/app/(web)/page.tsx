import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { PrinterTile } from "@/components/household/identity";
import { PaperSlip } from "@/components/household/paper-slip";
import { SitePage, VercelMark, vercelDeployUrl } from "@/components/household/site-frame";
import { signInDestination } from "@/lib/household/session";
import { fullModeEnabled, virtualPrintersEnabled } from "@/lib/environment";
import type { PrintDocument } from "@receipty/shared/print-document";
import styles from "./home.module.css";

// This page decides where a visitor belongs before showing anything: signed-in people go to their
// printers. A redirect is only a real HTTP redirect when it happens before streaming starts, so the
// page is allowed to block.
// See: https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/instant
export const instant = false;

export const metadata = {
  title: { absolute: "Welcome to Receipty" },
  description: fullModeEnabled()
    ? "Your personal paper agent. Chat, keep lists and notes, and send paper receipts to friends and family."
    : "Print anything on your receipt printer from an agent over MCP or your own scripts.",
};

/**
 * The slips the homepage's printer prints, one after another. home.module.css gives each slip a
 * quarter of the loop, so there are exactly four.
 */
const examples: { document: PrintDocument; printer: { icon: string; color: string } }[] = [
  {
    printer: { icon: "pip", color: "blue" },
    document: {
      version: 1,
      theme: "message",
      elements: [
        { type: "heading", text: "Sunday pancakes" },
        { type: "caption", text: "Shopping list" },
        { type: "divider" },
        { type: "list", style: "checkbox", items: ["Flour", "Eggs, a dozen", "Milk", "Butter", "Maple syrup", "Coffee"] },
      ],
    },
  },
  {
    printer: { icon: "biscuit", color: "amber" },
    document: {
      version: 1,
      theme: "message",
      elements: [
        { type: "heading", text: "From Nell" },
        { type: "caption", text: "To the kitchen" },
        { type: "divider" },
        { type: "text", text: "Pancakes on Sunday?\nI’ll put the coffee on at ten." },
      ],
    },
  },
  {
    printer: { icon: "lantern", color: "violet" },
    document: {
      version: 1,
      theme: "message",
      elements: [
        { type: "heading", text: "Word of the day" },
        { type: "divider" },
        { type: "heading", text: "PETRICHOR", style: "inverted", align: "center" },
        { type: "text", text: "noun. The smell of rain on dry earth." },
        { type: "divider" },
        { type: "text", text: "Use it at dinner.", align: "center" },
      ],
    },
  },
  {
    printer: { icon: "leaf", color: "green" },
    document: {
      version: 1,
      theme: "message",
      elements: [
        { type: "heading", text: "Tuesday" },
        { type: "caption", text: "To do" },
        { type: "divider" },
        {
          type: "list",
          style: "checkbox",
          items: [{ text: "Water the basil", done: true }, "Call Grandma", "Library books back", "Book the dentist"],
        },
      ],
    },
  },
];

/** Seconds each example slip takes to print, hang and fall. Matches the loop in home.module.css. */
const secondsPerSlip = 7;

export default async function Home() {
  const destination = await signInDestination();
  if (destination !== "/") redirect(destination);

  return (
    <SitePage>
      <main id="main" tabIndex={-1} className={styles.home}>
        <section className={styles.greeting} aria-labelledby="welcome-title">
          {/* The header names Receipty, so the greeting says what it is. Service mode has no built-in agent and no slips between people. */}
          {fullModeEnabled() ? (
            <>
              <h1 id="welcome-title" className={styles.headline}>
                Your personal paper agent.
              </h1>
              <p className={styles.lede}>
                Ask it for a shopping list, a riddle or tomorrow’s plan, and send paper receipts to friends and family.
              </p>
            </>
          ) : (
            <>
              <h1 id="welcome-title" className={styles.headline}>
                A receipt printer for your agents.
              </h1>
              <p className={styles.lede}>Print anything from an agent you connect over MCP, or from your own scripts.</p>
            </>
          )}
          <div className={styles.actions}>
            <Link className={styles.about} href="/about">
              What is Receipty? <ChevronRight size={16} aria-hidden="true" />
            </Link>
            <a className={styles.deploy} href={vercelDeployUrl} target="_blank" rel="noopener noreferrer">
              <VercelMark />
              <span>Deploy with Vercel</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
          <p className={styles.setup}>
            <strong>New printer?</strong> Scan the QR code on its claim receipt, or{" "}
            <Link className="text-link" href="/docs/setup">
              follow the setup guide
            </Link>{" "}
            to get started.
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
        <div className={styles.stage} role="img" aria-label="Examples of receipts Receipty prints">
          <div className={styles.machine} aria-hidden="true">
            <div className={styles.printer}>
              <span className={styles.printerName}>
                <PrinterTile printer={{ icon: "pip", color: "blue" }} />
                <span translate="no">pip</span>
              </span>
              <span className={styles.slot} />
            </div>
            <div className={styles.feed}>
              {examples.map((example, index) => (
                <div key={index} className={styles.fall} style={{ animationDelay: `${index * secondsPerSlip}s` }}>
                  <PaperSlip document={example.document} printer={example.printer} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </SitePage>
  );
}
