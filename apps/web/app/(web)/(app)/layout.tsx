import { Suspense, type ReactNode } from "react";
import { DesktopSidebar, NavigationDrawer } from "@/components/household/navigation";
import { NavigationPlaceholder } from "@/components/household/page-frame";
import { WorkspaceNavigation } from "@/components/household/workspace-navigation";

// The frame around every app page: the sidebar from 1024 px, the phone drawer, and the page itself.
// The frame shows at once. The navigation reads the session, so it streams in.
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <DesktopSidebar>
        <Suspense fallback={<NavigationPlaceholder />}>
          <WorkspaceNavigation placement="sidebar" />
        </Suspense>
      </DesktopSidebar>
      <main id="main" tabIndex={-1} className="workspace">
        {children}
      </main>
      <NavigationDrawer>
        <Suspense fallback={<NavigationPlaceholder />}>
          <WorkspaceNavigation placement="drawer" />
        </Suspense>
      </NavigationDrawer>
    </div>
  );
}
