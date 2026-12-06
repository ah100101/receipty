"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type MouseEvent } from "react";
import { ChevronDown } from "lucide-react";
import { docsPages, docsSections, normalizeDocsPath } from "./navigation";
import styles from "./docs.module.css";

function TrackGroups({ currentPath }: { currentPath: string }) {
  return (
    <>
      {docsSections.map((section) => (
        <section key={section.title} className={styles.track}>
          <p className={styles.trackHeading}>{section.title}</p>
          <ul className={styles.trackList}>
            {section.pages.map((page) => (
              <li key={page.href}>
                <Link
                  href={page.href}
                  className={styles.navLink}
                  aria-current={currentPath === page.href ? "page" : undefined}
                >
                  {page.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

export function DocsNav() {
  const pathname = usePathname();
  const currentPath = normalizeDocsPath(pathname);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const currentPage = docsPages.find((page) => page.href === currentPath);

  useEffect(() => {
    if (detailsRef.current) detailsRef.current.open = false;
  }, [currentPath]);

  function closeOnLinkClick(event: MouseEvent<HTMLElement>) {
    const opensInPlace = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    if (opensInPlace && event.target instanceof Element && event.target.closest("a[href]") && detailsRef.current) {
      detailsRef.current.open = false;
    }
  }

  return (
    <>
      <nav aria-label="Documentation" className={styles.sidebar}>
        <TrackGroups currentPath={currentPath} />
      </nav>
      <details ref={detailsRef} className={styles.mobileNav}>
        <summary className={styles.mobileNavSummary}>
          <span>
            Pages in Docs
            {currentPage && <span className={styles.mobileNavCurrent}> · {currentPage.title}</span>}
          </span>
          <ChevronDown size={18} className={styles.mobileNavChevron} aria-hidden="true" />
        </summary>
        <nav aria-label="Documentation" className={styles.mobileNavBody} onClickCapture={closeOnLinkClick}>
          <TrackGroups currentPath={currentPath} />
        </nav>
      </details>
    </>
  );
}
