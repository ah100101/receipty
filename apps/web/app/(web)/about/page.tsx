import { ArrowUpRight } from "lucide-react";
import { PaperSlip } from "@/components/household/paper-slip";
import { SitePage, VercelMark, projectRepositoryUrl, vercelDeployUrl } from "@/components/household/site-frame";
import { fullModeEnabled } from "@/lib/environment";
import styles from "./about.module.css";

export const metadata = {
  title: "What is Receipty?",
  description: "Receipty gives a small receipt printer a name, a face and its own agent.",
};

// What Receipty is, for someone who has not joined. Service mode has no built-in agent, no slips
// between people and no booth, so it describes printing from a connected agent or a script.

export default function About() {
  const fullMode = fullModeEnabled();
  return (
    <SitePage current="about">
      <main id="main" tabIndex={-1} className={styles.about}>
        <section className={styles.intro} aria-labelledby="about-title">
          <h1 id="about-title">What is Receipty?</h1>
          <p className={styles.lede}>
            {fullMode
              ? "Receipty gives a small receipt printer a name, a face and its own agent. Ask it for anything worth keeping on paper and it prints the answer as a receipt. Link printers with friends and family, and receipts travel between kitchens."
              : "Receipty gives a small receipt printer a name and a face, and lets your agents and scripts print on it."}
          </p>
        </section>

        <section className={styles.section} aria-labelledby="how-title">
          <h2 id="how-title">How it works</h2>
          <ol className={styles.steps}>
            <li>
              <span aria-hidden="true">1</span>
              <h3>Plug in a printer</h3>
              <p>A Receipty printer is a USB receipt printer with a small Wi-Fi board. It prints its own setup receipt to get online.</p>
            </li>
            <li>
              <span aria-hidden="true">2</span>
              <h3>Make it yours</h3>
              <p>Scan the code on its “Make this printer yours” receipt. You sign in with a passkey, so there is no password to remember.</p>
            </li>
            <li>
              <span aria-hidden="true">3</span>
              {fullMode ? (
                <>
                  <h3>Chat, then print</h3>
                  <p>Ask its agent from your phone, and it writes the receipt and prints it. You can also connect your own agent over MCP.</p>
                </>
              ) : (
                <>
                  <h3>Connect your agent</h3>
                  <p>Connect your own agent over MCP, or print from your own scripts.</p>
                </>
              )}
            </li>
          </ol>
        </section>

        <section className={styles.section} aria-labelledby="prints-title">
          <h2 id="prints-title">What it prints</h2>
          <div className={styles.kinds}>
            <article>
              <div className={styles.sample} aria-hidden="true">
                <PaperSlip
                  printer={null}
                  document={{
                    version: 1,
                    theme: "message",
                    elements: [
                      { type: "heading", text: "Tuesday" },
                      { type: "divider" },
                      { type: "list", style: "checkbox", items: [{ text: "Water the basil", done: true }, "Call Grandma"] },
                    ],
                  }}
                />
              </div>
              <h3>Lists and plans</h3>
              <p>Shopping lists and to-do lists you tick off with a pen.</p>
            </article>
            {fullMode && (
              <article>
                <div className={styles.sample} aria-hidden="true">
                  <PaperSlip
                    printer={null}
                    document={{
                      version: 1,
                      theme: "message",
                      elements: [{ type: "heading", text: "From Nell" }, { type: "divider" }, { type: "text", text: "Pancakes on Sunday?" }],
                    }}
                  />
                </div>
                <h3>Notes to people</h3>
                <p>Receipts print on their printer. Quiet hours hold night-time receipts until morning.</p>
              </article>
            )}
            {fullMode && (
              <article>
                <div className={styles.sample} aria-hidden="true">
                  {/* The booth's own sample photo, as the strip prints it: black and white. */}
                  <div className="slip">
                    <img className={styles.photo} src="/booth/lemons-2-silly.webp" width="640" height="640" loading="lazy" alt="" />
                    <p className={styles.photoCaption}>Cool Lemon · 1 of 3</p>
                  </div>
                </div>
                <h3>Photo booth strips</h3>
                <p>Three shots on paper, with a code for the full-size photos.</p>
              </article>
            )}
            <article>
              <div className={styles.sample} aria-hidden="true">
                <PaperSlip
                  printer={null}
                  document={{
                    version: 1,
                    theme: "message",
                    elements: [
                      { type: "caption", text: "Word of the day" },
                      { type: "heading", text: "PETRICHOR", style: "inverted", align: "center" },
                      { type: "text", text: "The smell of rain on dry earth." },
                    ],
                  }}
                />
              </div>
              <h3>Anything else</h3>
              <p>Riddles, recipes, a word of the day. If it fits on paper, ask.</p>
            </article>
          </div>
        </section>

        {fullMode && (
          <section className={styles.section} aria-labelledby="private-title">
            <h2 id="private-title">Your chats stay yours</h2>
            <p className={styles.narrow}>
              Your chats with a printer are private to you. They are kept for 90 days after you last use them, and you can delete one
              at any time. You sign in with a passkey.
            </p>
          </section>
        )}

        <section className={styles.open} aria-labelledby="open-title">
          <h2 id="open-title">Open source</h2>
          <p>Receipty is open source. Run your own network for your household, or join this one by invitation.</p>
          <div className={styles.openActions}>
            <a className={styles.deploy} href={vercelDeployUrl} target="_blank" rel="noopener noreferrer">
              <VercelMark />
              <span>Deploy with Vercel</span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
            <a className={styles.github} href={projectRepositoryUrl} target="_blank" rel="noopener noreferrer">
              View on GitHub <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>
    </SitePage>
  );
}
