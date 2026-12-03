import type { PrintDocument } from "@/lib/print/document";
import type { PrinterIdentity } from "./printer-identity";

/** A printer's first slip, a surprise after naming it: its own pixel icon, then a welcome. */
export function welcomeSlipDocument(printer: Pick<PrinterIdentity, "name" | "icon">): PrintDocument {
  return {
    version: 1,
    theme: "message",
    elements: [
      { type: "icon", icon: printer.icon, align: "center" },
      { type: "heading", text: "Welcome to Receipty!", style: "inverted", align: "center" },
      { type: "caption", text: `${printer.name} is ready`, align: "center" },
      { type: "divider", style: "double" },
      { type: "text", text: "Your next conversation can go on paper." },
    ],
  };
}
