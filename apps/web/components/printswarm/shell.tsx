import { DeliveryClock } from "./feed";
import type { ReactNode } from "react";
import { DesktopNavigation, ReviewEnvironment } from "./navigation";
import { Toaster } from "@/components/ui/sonner";
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="app-shell">
        <a className="skip" href="#main">
          Skip to content
        </a>
        <DesktopNavigation />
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
