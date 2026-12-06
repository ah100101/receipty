import type { Metadata, Viewport } from "next";
import { Figtree, IBM_Plex_Mono, Silkscreen } from "next/font/google";
import type { ReactNode } from "react";
import { fullModeEnabled, serviceOrigin } from "@/lib/environment";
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
const metadataBase =
  process.env.VERCEL_ENV || process.env.RECEIPTY_SERVICE_ORIGIN ? new URL(serviceOrigin()) : undefined;

const defaultDescription = fullModeEnabled()
  ? "Your personal paper agent. Chat, keep lists and notes, and send paper receipts to friends and family."
  : "Print anything on your receipt printer from an agent over MCP or your own scripts.";

export const metadata: Metadata = {
  metadataBase,
  title: { default: "Receipty", template: "%s · Receipty" },
  description: defaultDescription,
  openGraph: {
    type: "website",
    siteName: "Receipty",
  },
  twitter: {
    card: "summary_large_image",
  },
  robots: {
    index: false,
    follow: false,
    nocache: true,
    noarchive: true,
    nosnippet: true,
    noimageindex: true,
    googleBot: {
      index: false,
      follow: false,
      noarchive: true,
      nosnippet: true,
      noimageindex: true,
    },
  },
  referrer: "no-referrer",
  // Installing Receipty from the browser. The app pages swap in the person's printer tile
  // when they have one printer: app/(web)/(app)/layout.tsx.
  manifest: "/app-manifests/receipty",
  icons: {
    icon: { url: "/app-icons/receipty/svg", type: "image/svg+xml" },
    apple: "/app-icons/receipty/180",
  },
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
