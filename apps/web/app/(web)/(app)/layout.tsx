import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { HomePathProvider } from "@/components/household/header-home";
import { AppShellScrollLock, DesktopSidebar, NavigationDrawer, NavigationSkeleton } from "@/components/household/navigation";
import { WorkspaceNavigation } from "@/components/household/workspace-navigation";
import { fullModeEnabled } from "@/lib/environment";
import { printerAppIconVariant } from "@/lib/household/installed-app";
import { cachedMemberPrinters } from "@/lib/cached-reads";
import { householdSession, signInDestination } from "@/lib/household/session";

/**
 * A person with one printer installs Receipty wearing that printer's tile. With several, or none,
 * the app keeps Receipty's mark from the root layout. The pages here read the session anyway, so
 * this metadata streams in with them.
 */
export async function generateMetadata(): Promise<Metadata> {
  const session = await householdSession();
  const printers = session ? await cachedMemberPrinters(session.user.id) : [];
  if (printers.length !== 1) return {};
  const variant = printerAppIconVariant(printers[0]);
  return {
    manifest: `/app-manifests/${variant}`,
    icons: {
      icon: { url: `/app-icons/${variant}/svg`, type: "image/svg+xml" },
      apple: `/app-icons/${variant}/180`,
    },
  };
}

// The frame around every app page: the sidebar from 1024 px, the phone drawer, and the page itself.
// The frame shows at once. The navigation reads the session, so it streams in, as does where each
// page header's mark leads home.
export default function AppLayout({ children }: { children: ReactNode }) {
  // Not awaited: the header's mark waits for it inside its own Suspense.
  const homePath = signInDestination();
  return (
    <HomePathProvider homePath={homePath}>
      <div className="app-shell">
        <AppShellScrollLock />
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
