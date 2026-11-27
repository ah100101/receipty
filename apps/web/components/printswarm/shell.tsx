import { DeliveryClock } from "./feed";
import type { ReactNode } from "react";
import { Navigation, PhoneShell, ReviewBar } from "./navigation";
import { Toaster } from "@/components/ui/sonner";
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <Navigation />
      </aside>
      <main id="main" tabIndex={-1} className="workspace">
        <PhoneShell />
        {children}
      </main>
      <ReviewBar />
      <DeliveryClock />
      <Toaster theme="light" position="top-center" />
    </div>
  );
}
