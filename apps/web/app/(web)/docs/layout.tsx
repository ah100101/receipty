import type { ReactNode } from "react";
import { SitePage } from "@/components/household/site-frame";
import { DocsNav } from "@/components/docs/docs-nav";
import { DocsPager } from "@/components/docs/docs-pager";
import styles from "@/components/docs/docs.module.css";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <SitePage current="docs">
      <main id="main" tabIndex={-1} className={styles.shell}>
        <DocsNav />
        <div className={styles.content}>
          <article className={styles.article}>{children}</article>
          <DocsPager />
        </div>
      </main>
    </SitePage>
  );
}
