export interface DocPageEntry {
  readonly href: string;
  readonly title: string;
  readonly summary: string;
}

export interface DocSection {
  readonly title: string;
  readonly pages: readonly DocPageEntry[];
}

export const docsSections: readonly DocSection[] = [
  {
    title: "Using Receipty",
    pages: [
      {
        href: "/docs",
        title: "What you can do",
        summary: "Chat, lists, notes, photos, groups, and connected agents.",
      },
      {
        href: "/docs/setup",
        title: "Set up your printer",
        summary: "Plug in, join Wi-Fi, claim your printer, and turn on notifications.",
      },
      {
        href: "/docs/access-and-privacy",
        title: "Access, groups & privacy",
        summary: "How printers authenticate, how households and groups stay separate, and what is kept.",
      },
      {
        href: "/docs/help",
        title: "Passkeys, resets & help",
        summary: "Backup passkeys, Wi-Fi and ownership resets, monthly AI allowance, and troubleshooting.",
      },
    ],
  },
  {
    title: "Build & host your own",
    pages: [
      {
        href: "/docs/hardware",
        title: "What to buy",
        summary: "Tested 80 mm USB receipt printer, ESP32-S3 board, cables, and thermal paper.",
      },
      {
        href: "/docs/architecture",
        title: "Architecture & infrastructure",
        summary: "How the ESP32-S3 bridge, Next.js on Vercel, Postgres, Vercel Blob, and Better Auth work together.",
      },
      {
        href: "/docs/eve",
        title: "Built on Eve",
        summary: "How each printer's custom agent is built on the open-source Eve framework.",
      },
      {
        href: "/docs/self-hosting",
        title: "Deploy, flash & develop",
        summary: "Deploy your own instance on Vercel, flash boards, and test with virtual printers.",
      },
      {
        href: "/docs/api-and-mcp",
        title: "External agents & REST API",
        summary: "Connect MCP clients with OAuth or print from scripts using the REST API.",
      },
    ],
  },
];

export const docsPages: readonly DocPageEntry[] = docsSections.flatMap((section) => section.pages);

export function normalizeDocsPath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}
