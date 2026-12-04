import type { Metadata, Viewport } from "next";
import { Figtree, IBM_Plex_Mono, Silkscreen } from "next/font/google";
import type { ReactNode } from "react";
import { clockTimeHeadScript } from "@/lib/household/clock-time";
import { darkThemeColor, lightThemeColor, shellPreferencesScript } from "@/lib/household/shell-preferences";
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
  title: { default: "Receipty", template: "%s · Receipty" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  // Installing Receipty from the browser. The app pages swap in the person's printer tile
  // when they have one printer: app/(web)/(app)/layout.tsx.
  manifest: "/app-manifests/receipty",
  icons: { apple: "/app-icons/receipty/180" },
  appleWebApp: { title: "Receipty" },
};
// The browser's own bar takes the page's paper colour, matching light and dark modes.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: lightThemeColor },
    { media: "(prefers-color-scheme: dark)", color: darkThemeColor },
  ],
};
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The head script adds the remembered accent, sidebar state and theme to <html> before React hydrates.
    <html lang="en" className={[screen.variable, paper.variable, printer.variable].join(" ")} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: shellPreferencesScript + ";" + clockTimeHeadScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
