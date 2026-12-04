import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { AppMark } from "./identity";
import { ThemeToggle } from "./theme-toggle";
import styles from "./site-frame.module.css";

// The frame of the pages someone signed out reads: home, About and sign-in. Its header keeps the mark
// as the link home, as the app's own header does, with About and Sign in beside it.

export const projectRepositoryUrl = "https://github.com/ah100101/receipty";

export function SitePage({ current, children }: { current?: "about" | "sign-in"; children: ReactNode }) {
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
          {current !== "sign-in" && (
            <Link className={styles.signIn} href="/sign-in">
              Sign in
            </Link>
          )}
        </nav>
      </header>
      {children}
      <footer className={styles.footer}>
        <div>
          <p>Receipty is open source. Host your own, or join this one by invitation.</p>
          <nav aria-label="Footer" className={styles.footerLinks}>
            <Link href="/about">About</Link>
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
