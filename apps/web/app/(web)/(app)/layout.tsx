import { Suspense, type ReactNode } from "react";
import { DesktopSidebar, NavigationDrawer, NavigationSkeleton } from "@/components/household/navigation";
import { WorkspaceNavigation } from "@/components/household/workspace-navigation";
import { fullModeEnabled } from "@/lib/environment";

// The frame around every app page: the sidebar from 1024 px, the phone drawer, and the page itself.
// The frame shows at once. The navigation reads the session, so it streams in.
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <DesktopSidebar>
        <Suspense fallback={<NavigationSkeleton placement="sidebar" fullMode={fullModeEnabled()} />}>
          <WorkspaceNavigation placement="sidebar" />
        </Suspense>
      </DesktopSidebar>
      <main id="main" tabIndex={-1} className="workspace">
        {children}
      </main>
      <NavigationDrawer>
        <Suspense fallback={<NavigationSkeleton placement="drawer" fullMode={fullModeEnabled()} />}>
          <WorkspaceNavigation placement="drawer" />
        </Suspense>
      </NavigationDrawer>
    </div>
  );
}
