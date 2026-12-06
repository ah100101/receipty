"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { docsPages, normalizeDocsPath } from "./navigation";
import styles from "./docs.module.css";

export function DocsPager() {
  const currentPath = normalizeDocsPath(usePathname());
  const index = docsPages.findIndex((page) => page.href === currentPath);
  if (index === -1) return null;

  const previous = index > 0 ? docsPages[index - 1] : null;
  const next = index < docsPages.length - 1 ? docsPages[index + 1] : null;
  if (!previous && !next) return null;

  return (
    <nav aria-label="Adjacent documentation pages" className={styles.pager}>
      {previous && (
        <Link href={previous.href} className={styles.pagerLink}>
          <span className={styles.pagerLabel}>
            <ChevronLeft size={14} aria-hidden="true" />
            Previous
          </span>
          <span className={styles.pagerTitle}>{previous.title}</span>
        </Link>
      )}
      {next && (
        <Link href={next.href} className={`${styles.pagerLink} ${styles.pagerNext}`}>
          <span className={styles.pagerLabel}>
            Next
            <ChevronRight size={14} aria-hidden="true" />
          </span>
          <span className={styles.pagerTitle}>{next.title}</span>
        </Link>
      )}
    </nav>
  );
}
