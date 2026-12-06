"use client";

import { isValidElement, useEffect, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import styles from "./docs.module.css";

function extractText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return extractText(node.props.children);
  return "";
}

function detectLanguage(node: ReactNode): string | null {
  if (!isValidElement<{ className?: string }>(node)) return null;
  const match = node.props.className?.match(/language-([a-z0-9-]+)/i);
  return match ? match[1] : null;
}

export function DocCodeBlock({ children, ...rest }: ComponentPropsWithoutRef<"pre">) {
  const [outcome, setOutcome] = useState<"copied" | "blocked" | null>(null);
  const language = detectLanguage(children);

  useEffect(() => {
    if (outcome !== "copied") return;
    const timer = window.setTimeout(() => setOutcome(null), 2000);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  async function handleCopy() {
    if (!navigator.clipboard) {
      setOutcome("blocked");
      return;
    }
    const rawText = extractText(children);
    const copyText = rawText.endsWith("\n") ? rawText.slice(0, -1) : rawText;
    try {
      await navigator.clipboard.writeText(copyText);
      setOutcome("copied");
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      setOutcome("blocked");
    }
  }

  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeBar}>
        <span className={styles.codeLang} translate="no">
          {language ?? "text"}
        </span>
        <button type="button" className={styles.copyButton} onClick={handleCopy}>
          {outcome === "copied" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {outcome === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className={styles.pre} {...rest}>
        {children}
      </pre>
      <span className="sr-only" role="status">
        {outcome === "copied" ? "Copied to clipboard" : ""}
      </span>
      {outcome === "blocked" && (
        <p className={styles.copyError} role="alert">
          Select the text and copy it manually.
        </p>
      )}
    </div>
  );
}
