import { Suspense, type ReactNode } from "react";
import { HomePathProvider } from "@/components/household/header-home";
import { DesktopSidebar, NavigationDrawer, NavigationSkeleton } from "@/components/household/navigation";
import { WorkspaceNavigation } from "@/components/household/workspace-navigation";
import { fullModeEnabled } from "@/lib/environment";
import { signInDestination } from "@/lib/household/session";

// The frame around every app page: the sidebar from 1024 px, the phone drawer, and the page itself.
// The frame shows at once. The navigation reads the session, so it streams in, as does where each
// page header's mark leads home.
export default function AppLayout({ children }: { children: ReactNode }) {
  // Not awaited: the header's mark waits for it inside its own Suspense.
  const homePath = signInDestination();
  return (
    <HomePathProvider homePath={homePath}>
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
    </HomePathProvider>
  );
}
