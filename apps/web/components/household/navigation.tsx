"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { BookOpen, Camera, Images, ListTodo, Menu, Plus, Printer as PrinterIcon, Settings, StickyNote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Sidebar, SidebarMenuButton, SidebarTrigger } from "@/components/ui/sidebar";
import type { WorkspaceNavigationData } from "@/lib/household/navigation";
import { rememberSidebarCollapsed, rememberViewerAccent, sidebarRemembersCollapsed } from "@/lib/household/shell-preferences";
import { AppMark, Avatar, GroupMosaic, PrinterTile } from "./identity";
import { IdentityPlaceholder, TextPlaceholder } from "./placeholders";
import { ThemeToggle } from "./theme-toggle";

// The workspace navigation. From 1024 px wide it is a sidebar that collapses to icons. Narrower, it is
// a drawer that the menu button in every page header opens. Both show the same items.

type Placement = "sidebar" | "drawer";

// One drawer for the whole app. The layout mounts it, and each page header's menu button opens it.
const navigationDrawer = Dialog.createHandle();

// The stylesheet collapses the sidebar from an attribute on <html>, which the head script sets from a
// cookie before the first paint. Each component that shows the state reads it with useSyncExternalStore:
// it hydrates with the server's expanded state, then updates to the attribute. A shared React state would
// change before the streamed navigation hydrates, and React does not patch the attributes that differ.
const sidebarListeners = new Set<() => void>();

function subscribeToSidebar(listener: () => void) {
  sidebarListeners.add(listener);
  return () => {
    sidebarListeners.delete(listener);
  };
}

const sidebarIsCollapsed = () => document.documentElement.dataset.sidebar === "collapsed";

function showSidebarCollapsed(collapsed: boolean) {
  if (collapsed) document.documentElement.dataset.sidebar = "collapsed";
  else delete document.documentElement.dataset.sidebar;
  for (const listener of sidebarListeners) listener();
}

function useSidebarCollapsed() {
  return useSyncExternalStore(subscribeToSidebar, sidebarIsCollapsed, () => false);
}

function toggleSidebar() {
  const collapsed = !sidebarIsCollapsed();
  rememberSidebarCollapsed(collapsed);
  showSidebarCollapsed(collapsed);
}

/** Locks document root scrolling while the app shell is visible, releasing it when Activity hides the app for public pages. */
export function AppShellScrollLock() {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.appShell = "";
    return () => {
      delete root.dataset.appShell;
    };
  }, []);
  return null;
}

/** The desktop sidebar's frame, shown at once. Its navigation streams in once the session is read. */
export function DesktopSidebar({ children }: { children: ReactNode }) {
  // React's development remount clears what the head script put on <html>, so put it back. Production never needs this.
  useLayoutEffect(() => {
    if (sidebarRemembersCollapsed() !== sidebarIsCollapsed()) showSidebarCollapsed(sidebarRemembersCollapsed());
  }, []);

  return <Sidebar>{children}</Sidebar>;
}

/** The phone drawer. It is mounted from the first paint, so the menu button works before the navigation arrives. */
export function NavigationDrawer({ children }: { children: ReactNode }) {
  return (
    <Sheet handle={navigationDrawer}>
      <SheetContent side="right" className="navigation-sheet">
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  );
}

/** The menu button in a page header. CSS hides it from 1024 px, where the sidebar shows instead. */
export function NavigationDrawerTrigger() {
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = trigger.current;
    if (!button) return;
    // CSS owns the breakpoint. Close the drawer when a wider window hides its button.
    const observer = new ResizeObserver(() => {
      if (!button.getClientRects().length && navigationDrawer.isOpen) navigationDrawer.close();
    });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);
  return (
    <SheetTrigger
      handle={navigationDrawer}
      render={<Button ref={trigger} className="drawer-trigger" variant="ghost" size="icon" aria-label="Open navigation" />}
    >
      <Menu size={20} aria-hidden="true" />
    </SheetTrigger>
  );
}

function closeDrawerOnLinkClick(event: MouseEvent<HTMLElement>) {
  const opensInPlace = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  if (opensInPlace && event.target instanceof Element && event.target.closest("a[href]")) navigationDrawer.close();
}

/** The item a page belongs to, so that item stays marked on the page's sub-pages. */
function activeDestination(path: string) {
  if (/^\/todo(?:\/|$)/.test(path)) return "/todo";
  if (/^\/notes(?:\/|$)/.test(path)) return "/notes";
  if (/^\/camera(?:\/|$)/.test(path)) return "/camera";
  if (/^\/booth(?:\/|$)/.test(path)) return "/booth";
  return (
    path.match(/^\/groups\/[^/]+\/people\/[^/]+/)?.[0] ??
    path.match(/^\/groups\/[^/]+/)?.[0] ??
    path.match(/^\/printers\/[^/]+/)?.[0]
  );
}

function NavigationFrame({
  placement,
  heading,
  signedOut = false,
  children,
}: {
  placement: Placement;
  heading: ReactNode;
  /** The stylesheet hides the page headers' menu button for someone signed out, who has nothing to open. */
  signedOut?: boolean;
  children?: ReactNode;
}) {
  const collapsed = useSidebarCollapsed();
  return (
    <nav
      id={placement === "sidebar" ? "desktop-navigation" : undefined}
      aria-label="Workspace"
      data-signed-out={signedOut || undefined}
      onClickCapture={placement === "drawer" ? closeDrawerOnLinkClick : undefined}
    >
      {placement === "drawer" && (
        <div className="brand">
          <AppMark />
          <span translate="no">Receipty</span>
        </div>
      )}
      {placement === "sidebar" && (
        <div className="sidebar-heading" data-slot="sidebar-header">
          <p className="nav-heading nav-text">{heading}</p>
          <SidebarTrigger expanded={!collapsed} aria-controls="desktop-navigation" onClick={toggleSidebar} />
        </div>
      )}
      {children}
    </nav>
  );
}

/**
 * Tells the stylesheet whose accent to use, and remembers it for the next full load. Primary buttons take
 * the color of the person's first printer: docs/design.md, "Color". Someone signed out gets the default.
 */
function ViewerAccent({ color }: { color: string | null }) {
  useEffect(() => rememberViewerAccent(color), [color]);
  return <span hidden data-viewer-color={color ?? "blue"} />;
}

function useCollapsed(placement: Placement) {
  const collapsed = useSidebarCollapsed();
  return placement === "sidebar" && collapsed;
}

function DocsFooterLink({ collapsed }: { collapsed: boolean }) {
  const link = (
    <Link href="/docs" className="nav-footer-action" aria-label="Docs" title={collapsed ? undefined : "Docs"}>
      <BookOpen size={18} aria-hidden="true" />
    </Link>
  );
  return collapsed ? <SidebarMenuButton tooltip="Docs" render={link} /> : link;
}

/** A signed-in person's printers, to-do lists, groups and the people in them, then their account. */
export function Navigation({
  placement,
  personName,
  personPhotoMediaId,
  serviceMode,
  navigation: { printers, groups, people },
}: {
  placement: Placement;
  personName: string;
  personPhotoMediaId: string | null;
  serviceMode: boolean;
  navigation: WorkspaceNavigationData;
}) {
  const path = usePathname();
  const collapsed = useCollapsed(placement);
  const destination = activeDestination(path);
  const personPage = path.match(/^\/groups\/([^/]+)\/people\/([^/]+)/);
  const printerHeading = printers.length > 1 ? "Your printers" : "Your printer";

  function item(href: string, label: string, icon: ReactNode, inSection = false, prefetch?: boolean) {
    return (
      <SidebarMenuButton
        key={href}
        tooltip={collapsed ? label : undefined}
        render={
          <Link
            className="nav-item"
            href={href}
            prefetch={prefetch}
            aria-label={label}
            aria-current={path === href ? "page" : inSection ? "location" : undefined}
          >
            {icon}
            <span className="nav-text">{label}</span>
          </Link>
        }
      />
    );
  }

  return (
    <NavigationFrame placement={placement} heading={printerHeading}>
      {placement === "sidebar" && <ViewerAccent color={printers[0]?.color ?? "blue"} />}
      <div className="nav-body">
        <section>
          {placement === "drawer" && <p className="nav-heading">{printerHeading}</p>}
          {printers.map((printer) => {
            const printerPath = "/printers/" + printer.id;
            const settingsPath = printerPath + "/settings";
            const consolePath = printerPath + "/console";
            const isCurrentPrinter = destination === printerPath;
            const inConnections = path === printerPath + "/connect";
            const inPrinterTools = path === settingsPath || path === consolePath || inConnections;
            const tile = <PrinterTile printer={printer} />;
            return (
              <div key={printer.id}>
                {serviceMode && isCurrentPrinter ? (
                  // In service mode a printer's home is its console, so its own row is not a link.
                  <div className="nav-item nav-identity" title={printer.name}>
                    {tile}
                    <span className="nav-text">{printer.name}</span>
                  </div>
                ) : (
                  item(
                    serviceMode ? consolePath : printerPath,
                    printer.name,
                    tile,
                    isCurrentPrinter && !inPrinterTools,
                    !serviceMode && !isCurrentPrinter ? true : undefined,
                  )
                )}
                {isCurrentPrinter && (
                  <div className="nav-children">
                    {item(settingsPath, "Printer settings", <Settings aria-hidden="true" />)}
                    {item(consolePath, "Printer console", <PrinterIcon aria-hidden="true" />, inConnections)}
                  </div>
                )}
              </div>
            );
          })}
          {!printers.length && <p className="nav-text text-meta">Scan a claim receipt to add a printer.</p>}
        </section>
        {groups && printers.length > 0 && item("/todo", "To-do", <ListTodo aria-hidden="true" />, destination === "/todo")}
        {groups && printers.length > 0 && item("/notes", "Notes", <StickyNote aria-hidden="true" />, destination === "/notes")}
        {groups && printers.length > 0 && item("/camera", "Camera", <Camera aria-hidden="true" />, destination === "/camera")}
        {groups && printers.length > 0 && item("/booth", "Photo Booth", <Images aria-hidden="true" />, destination === "/booth")}
        {groups && (
          <section>
            <div className="nav-label">
              <p className="nav-heading">Groups</p>
              <SidebarMenuButton
                tooltip={collapsed ? "Create or join a group" : undefined}
                render={
                  <Link
                    href="/groups/new"
                    aria-label="Create or join a group"
                    aria-current={path === "/groups/new" ? "page" : undefined}
                  >
                    <Plus size={16} aria-hidden="true" />
                  </Link>
                }
              />
            </div>
            {groups.map((group) =>
              item(
                "/groups/" + group.id,
                group.name,
                <GroupMosaic printerColors={group.printerColors} photoMediaId={group.photoMediaId} />,
                destination === "/groups/" + group.id,
              ),
            )}
          </section>
        )}
        {people && people.length > 0 && (
          <section>
            <p className="nav-heading">People</p>
            {people.map((person) => {
              // A person's slips live in each group you share. Keep the one open now, or else open the first.
              const groupId =
                personPage?.[2] === person.userId && person.groupIds.includes(personPage[1])
                  ? personPage[1]
                  : person.groupIds[0];
              const href = `/groups/${groupId}/people/${person.userId}`;
              return item(href, person.name, <Avatar name={person.name} color={person.color} photoMediaId={person.photoMediaId} />, destination === href);
            })}
          </section>
        )}
      </div>
      <div className="nav-footer">
        {item("/account", personName, <Avatar name={personName} color={printers[0]?.color} photoMediaId={personPhotoMediaId} />)}
        <DocsFooterLink collapsed={collapsed} />
        <ThemeToggle variant="nav" collapsed={collapsed} />
      </div>
    </NavigationFrame>
  );
}

/** For someone signed out, who reached a page from paper. That page has its own sign-in, so this holds only the name. */
export function GuestNavigation({ placement }: { placement: Placement }) {
  const collapsed = useCollapsed(placement);
  return (
    <NavigationFrame placement={placement} heading={<span translate="no">Receipty</span>} signedOut>
      {placement === "sidebar" && <ViewerAccent color={null} />}
      <div className="nav-footer">
        <DocsFooterLink collapsed={collapsed} />
        <ThemeToggle variant="nav" collapsed={collapsed} />
      </div>
    </NavigationFrame>
  );
}

/** The navigation while the session is read, laid out as a signed-in person's: docs/design.md, "Loading". */
export function NavigationSkeleton({ placement, fullMode }: { placement: Placement; fullMode: boolean }) {
  const collapsed = useCollapsed(placement);
  const row = (identity: ReactNode, width: string) => (
    <span className="nav-item">
      {identity}
      <span className="nav-text">
        <TextPlaceholder width={width} />
      </span>
    </span>
  );
  const heading = <TextPlaceholder width="6.5em" />;
  return (
    <NavigationFrame placement={placement} heading={heading}>
      <div className="nav-body" inert>
        <section>
          {placement === "drawer" && <p className="nav-heading">{heading}</p>}
          {row(<IdentityPlaceholder kind="printer-tile" />, "4.5em")}
          {/* Shown only on a printer's pages, where the printer opens these rows: globals.css. */}
          <div className="nav-children printer-rows-placeholder">
            <span className="nav-item">
              <Settings aria-hidden="true" />
              <span className="nav-text">Printer settings</span>
            </span>
            <span className="nav-item">
              <PrinterIcon aria-hidden="true" />
              <span className="nav-text">Printer console</span>
            </span>
          </div>
        </section>
        {fullMode && (
          <>
            <span className="nav-item">
              <ListTodo aria-hidden="true" />
              <span className="nav-text">To-do</span>
            </span>
            <span className="nav-item">
              <StickyNote aria-hidden="true" />
              <span className="nav-text">Notes</span>
            </span>
            <span className="nav-item">
              <Camera aria-hidden="true" />
              <span className="nav-text">Camera</span>
            </span>
            <span className="nav-item">
              <Images aria-hidden="true" />
              <span className="nav-text">Photo Booth</span>
            </span>
            <section>
              <div className="nav-label">
                <p className="nav-heading">Groups</p>
                <span className="nav-add-placeholder" aria-hidden="true">
                  <Plus size={16} aria-hidden="true" />
                </span>
              </div>
              {row(<IdentityPlaceholder kind="mosaic" />, "6em")}
            </section>
          </>
        )}
      </div>
      <div className="nav-footer">
        <span className="nav-item" inert>
          <IdentityPlaceholder kind="avatar" />
          <span className="nav-text">
            <TextPlaceholder width="4em" />
          </span>
        </span>
        <DocsFooterLink collapsed={collapsed} />
        <ThemeToggle variant="nav" collapsed={collapsed} />
      </div>
    </NavigationFrame>
  );
}
