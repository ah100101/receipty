import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";
import type { MDXComponents } from "mdx/types";
import { ArrowUpRight } from "lucide-react";
import { DocCodeBlock } from "@/components/docs/doc-code-block";
import styles from "@/components/docs/docs.module.css";

function MdxAnchor({ href, children, ...rest }: ComponentPropsWithoutRef<"a">) {
  if (!href) return <a {...rest}>{children}</a>;
  if (href.startsWith("/")) {
    return (
      <Link href={href} {...rest}>
        {children}
      </Link>
    );
  }
  if (href.startsWith("http://") || href.startsWith("https://")) {
    return (
      <a href={href} className={styles.externalLink} target="_blank" rel="noopener noreferrer" {...rest}>
        <span>{children}</span>
        <ArrowUpRight size={14} aria-hidden="true" />
      </a>
    );
  }
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

function MdxTable(props: ComponentPropsWithoutRef<"table">) {
  return (
    <div className={styles.tableWrap}>
      <table {...props} />
    </div>
  );
}

export function useMDXComponents(components: MDXComponents): MDXComponents {
  return {
    a: MdxAnchor,
    pre: DocCodeBlock,
    table: MdxTable,
    ...components,
  };
}
