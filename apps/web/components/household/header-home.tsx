"use client";

import Link from "next/link";
import { createContext, Suspense, use, useContext, type ReactNode } from "react";
import { AppMark } from "./identity";

// The app mark at the start of every page header links home: a signed-in person's printer chat (or
// Account, with several printers), and the homepage for someone signed out. The app layout starts
// reading where that is and passes the promise down, as Next's docs show for data in context:
// https://nextjs.org/docs/app/guides/single-page-applications

const HomePathContext = createContext<Promise<string> | null>(null);

export function HomePathProvider({ homePath, children }: { homePath: Promise<string>; children: ReactNode }) {
  return <HomePathContext value={homePath}>{children}</HomePathContext>;
}

export function HeaderHome() {
  const homePath = useContext(HomePathContext);
  if (!homePath) throw new Error("HeaderHome needs a HomePathProvider above it.");
  return (
    // The mark shows at once. It becomes a link once the session says where home is.
    <Suspense
      fallback={
        <span className="header-home" aria-hidden="true">
          <AppMark />
        </span>
      }
    >
      <HomeLink homePath={homePath} />
    </Suspense>
  );
}

function HomeLink({ homePath }: { homePath: Promise<string> }) {
  const href = use(homePath);
  const isPrinterChat = /^\/printers\/[^/]+$/.test(href);
  return (
    <Link
      className="header-home"
      href={href}
      prefetch={isPrinterChat ? true : undefined}
      aria-label="Receipty home"
      title="Receipty home"
    >
      <AppMark />
    </Link>
  );
}
