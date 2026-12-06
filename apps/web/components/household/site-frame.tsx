import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { AppMark } from "./identity";
import { ThemeToggle } from "./theme-toggle";
import styles from "./site-frame.module.css";

// The frame of the public pages: home, About, Docs, and sign-in. Its header keeps the mark
// as the link home, as the app's own header does, with About, Docs, and Sign in (or Open app
// when a signed-in person visits About or Docs) beside it.

export const projectRepositoryUrl = "https://github.com/ah100101/receipty";

export function SitePage({ current, children }: { current?: "about" | "docs" | "sign-in"; children: ReactNode }) {
  const swapActionForSignedIn = current === "about" || current === "docs";
  return (
    <div className={styles.page}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className={styles.header}>
        <Link className={styles.home} href="/" aria-label="Receipty home">
          <AppMark />
          <span className={styles.name} translate="no">
            Receipty
          </span>
        </Link>
        <nav aria-label="Site" className={styles.links}>
          <Link href="/about" aria-current={current === "about" ? "page" : undefined}>
            About
          </Link>
          <Link href="/docs" aria-current={current === "docs" ? "page" : undefined}>
            Docs
          </Link>
          {current !== "sign-in" && (
            <>
              <Link
                className={swapActionForSignedIn ? `${styles.signIn} ${styles.showWhenSignedOut}` : styles.signIn}
                href="/sign-in"
              >
                Sign in
              </Link>
              {swapActionForSignedIn && (
                <Link className={`${styles.signIn} ${styles.showWhenSignedIn}`} href="/">
                  Open app
                </Link>
              )}
            </>
          )}
        </nav>
      </header>
      {children}
      <footer className={styles.footer}>
        <div>
          <p>Receipty is open source. Host your own, or join this one by invitation.</p>
          <nav aria-label="Footer" className={styles.footerLinks}>
            <Link href="/about">About</Link>
            <Link href="/docs">Docs</Link>
            <a href={projectRepositoryUrl}>
              GitHub <ArrowUpRight size={14} aria-hidden="true" />
            </a>
            <ThemeToggle variant="footer" className={styles.themeToggle} />
          </nav>
        </div>
      </footer>
    </div>
  );
}
