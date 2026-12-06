import type { PrintDocument } from "@receipty/shared/print-document";
import type { PrinterIdentity } from "@receipty/shared/printer-identity";

export type WelcomeSlipOptions = { fullMode: boolean; origin: string };

/** A printer's first post-claim slip: its chosen pixel icon, name, starter ideas, and quick-open QR. */
export function welcomeSlipDocument(
  printer: Pick<PrinterIdentity, "name" | "icon">,
  { fullMode, origin }: WelcomeSlipOptions,
): PrintDocument {
  const subtitle = fullMode ? `Meet ${printer.name}, your personal paper agent` : `${printer.name} is online and ready`;
  const starterItems = fullMode
    ? [
        `Ask ${printer.name} to research something, plan dinner, or attach a photo or file with +.`,
        "Open To-do or Notes to print a live list or note anytime.",
        "Try Camera or Photo Booth for a photo or 3-shot strip with AI captions.",
        "Set quiet hours in Printer settings so paper waits overnight.",
      ]
    : [
        "Connect an agent over MCP from Manage connections.",
        "Create a script token to print from curl, cron, or webhooks.",
        "Check live status and recent receipts in Printer console.",
        "Set quiet hours in Printer settings so paper waits overnight.",
      ];

  return {
    version: 1,
    theme: "message",
    frame: "corner-marks",
    elements: [
      { type: "icon", icon: printer.icon, size: "medium", align: "center" },
      { type: "heading", text: "Welcome to Receipty!", style: "inverted", size: "medium", align: "center" },
      { type: "caption", text: subtitle, align: "center" },
      { type: "divider", style: "double" },
      { type: "heading", text: "Try right now", size: "small" },
      { type: "list", style: "bullet", items: starterItems },
      { type: "divider", style: "dashed" },
      { type: "qr", href: origin, label: "Open Receipty", align: "center" },
      { type: "divider", style: "dotted" },
      { type: "caption", text: "ESP32-S3 BOOT · 5s Wi-Fi · 30s reset", align: "center" },
    ],
  };
}
