import { DeliveryClock } from "./feed";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { DesktopNavigation, ReviewEnvironment } from "./navigation";
import { Toaster } from "@/components/ui/sonner";
export async function AppShell({ children }: { children: ReactNode }) {
  const collapsed = (await cookies()).get("printswarm-sidebar")?.value === "collapsed";
  return (
    <>
      <div className="app-shell">
        <a className="skip" href="#main">
          Skip to content
        </a>
        <DesktopNavigation initiallyCollapsed={collapsed} />
        <main id="main" tabIndex={-1} className="workspace">
          {children}
        </main>
      </div>
      <ReviewEnvironment />
      <DeliveryClock />
      <Toaster theme="light" position="top-center" />
    </>
  );
}
