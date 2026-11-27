import type { Metadata } from "next";
import { Figtree, IBM_Plex_Mono, Silkscreen } from "next/font/google";
import type { ReactNode } from "react";
import "../globals.css";
const screen = Figtree({ subsets: ["latin"], variable: "--screen-family", display: "swap" });
const paper = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "600"],
  variable: "--paper-family",
  display: "swap",
});
const printer = Silkscreen({
  subsets: ["latin"],
  weight: "400",
  variable: "--printer-family",
  display: "swap",
});
export const metadata: Metadata = {
  title: { default: "Printswarm", template: "%s · Printswarm" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};
export default function PrototypeRoot({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={[screen.variable, paper.variable, printer.variable].join(" ")}>
      <body>{children}</body>
    </html>
  );
}
