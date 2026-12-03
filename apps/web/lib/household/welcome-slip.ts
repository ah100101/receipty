import type { PrintDocument } from "@/lib/print/document";

/** The words of a printer's first slip. The welcome page previews them as the person names it. */
export function welcomeSlipLines(printerName: string) {
  return {
    heading: "Welcome to Receipty!",
    caption: `${printerName} is ready`,
    text: "Your next conversation can go on paper.",
  };
}

export function welcomeSlipDocument(printerName: string): PrintDocument {
  const lines = welcomeSlipLines(printerName);
  return {
    version: 1,
    theme: "message",
    elements: [
      { type: "heading", text: lines.heading },
      { type: "caption", text: lines.caption },
      { type: "text", text: lines.text },
    ],
  };
}
