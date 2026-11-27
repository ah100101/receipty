"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ListTodo,
  Menu,
  PrinterCheck,
  SlidersHorizontal,
  Plus,
  Printer as PrinterIcon,
  ReceiptText,
  RotateCcw,
  Settings,
} from "lucide-react";
import { Disclosure } from "./disclosure";
import { Button } from "@/components/ui/button";
import { Sidebar, SidebarMenuButton, SidebarTrigger } from "@/components/ui/sidebar";
import { Popover, PopoverContent, PopoverTrigger, PopoverTitle } from "@/components/ui/popover";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, GroupMosaic, PrinterName, PrinterTile } from "./identity";
import { people, ReviewLink, reviewHref, reviewScenarios, useReview } from "./review";
import { associatedPrinters, hasGroupAccess } from "@/lib/prototype/data";
import type { PersonId } from "@/lib/prototype/fixtures";
import type { ReactNode } from "react";

function Navigation({
  close,
  collapsed = false,
  toggle,
}: {
  close?: () => void;
  collapsed?: boolean;
  toggle?: ReactNode;
}) {
  const { data, viewer, mode, owned, name, scenario, query } = useReview();
  const path = usePathname();
  const [intendedHref, setIntendedHref] = useState<string>();
  const isList = /^(?:\/todo(?:\/|$)|\/printers\/[^/]+\/todo(?:\/|$))/.test(path);
  const groupBase = path.match(/^\/groups\/[^/]+/)?.[0];
  const personId = path.match(/^\/groups\/[^/]+\/people\/([^/]+)/)?.[1] ?? query.get("fromPerson");
  const consentPrinter =
    path === "/connect/consent" &&
    (owned.find((printer) => printer.id === query.get("printer")) ?? owned[0]);
  const printerBase = consentPrinter
    ? "/printers/" + consentPrinter.id
    : path.match(/^\/printers\/[^/]+/)?.[0];
  const activeDestination = isList
    ? "/todo"
    : groupBase && personId
      ? groupBase + "/people/" + personId
      : (groupBase ?? printerBase);
  function item(
    href: string,
    label: string,
    icon: ReactNode,
    inSection = false,
    visibleLabel: ReactNode = label,
  ) {
    return (
      <SidebarMenuButton
        key={href}
        tooltip={collapsed ? label : undefined}
        render={
          <ReviewLink
            className="nav-item"
            href={href}
            prefetch={intendedHref === href ? null : false}
            onMouseEnter={() => setIntendedHref(href)}
            onFocus={() => setIntendedHref(href)}
            aria-label={label}
            aria-current={path === href ? "page" : inSection ? "location" : undefined}
          >
            {icon}
            <span className="nav-text">{visibleLabel}</span>
          </ReviewLink>
        }
      />
    );
  }
  const printerHeading = owned.length > 1 ? "Your printers" : "Your printer";
  const availableGroups = data.groups.filter((group) => hasGroupAccess(group, owned));
  const peers = new Set(
    data.printers
      .filter((p) => availableGroups.some((g) => g.printerIds.includes(p.id)))
      .flatMap((p) => p.members),
  );
  return (
    <nav
      id={toggle ? "desktop-navigation" : undefined}
      aria-label="Workspace"
      onClickCapture={(event) => {
        if (
          event.target instanceof Element &&
          event.target.closest("a[href]") &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey
        )
          close?.();
      }}
    >
      {close && (
        <div className="brand">
          <PrinterIcon size={25} strokeWidth={2.25} />
          Printswarm
        </div>
      )}
      {toggle && (
        <div className="sidebar-heading" data-slot="sidebar-header">
          <h2 className="nav-text">{printerHeading}</h2>
          {toggle}
        </div>
      )}
      <div className="nav-body">
        <section>
          {!toggle && <h2>{printerHeading}</h2>}
          {owned.map((printer) => {
            const printerPath = "/printers/" + printer.id;
            const isCurrentPrinter = activeDestination === printerPath;
            const settingsPath = printerPath + "/settings";
            const consolePath = printerPath + "/console";
            const inConnections = path === printerPath + "/connect" || path === "/connect/consent";
            const inPrinterTools = path === settingsPath || path === consolePath || inConnections;
            return (
              <div key={printer.id} className="nav-destination">
                {mode === "service" && isCurrentPrinter ? (
                  <div className="nav-item nav-identity" title={printer.name}>
                    <PrinterTile printer={printer} />
                    <span className="nav-text">
                      <PrinterName printer={printer} />
                    </span>
                  </div>
                ) : (
                  item(
                    mode === "service" ? consolePath : printerPath,
                    printer.name,
                    <PrinterTile printer={printer} />,
                    isCurrentPrinter && !inPrinterTools,
                    <PrinterName printer={printer} />,
                  )
                )}
                {isCurrentPrinter && (
                  <div className="nav-children">
                    {item(settingsPath, "Printer settings", <Settings aria-hidden="true" />)}
                    {item(
                      consolePath,
                      "Printer console",
                      <PrinterIcon aria-hidden="true" />,
                      inConnections,
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {!owned.length &&
            item("/claim/kitchen", "Claim a printer", <PrinterCheck aria-hidden="true" />)}
        </section>
        {mode !== "service" && (
          <>
            {owned.length > 0 && item("/todo", "To-do", <ListTodo aria-hidden="true" />, isList)}
            <section>
              <div className="nav-label">
                <h2>Groups</h2>
                <SidebarMenuButton
                  tooltip={collapsed ? "Create or join a group" : undefined}
                  render={
                    <ReviewLink
                      aria-label="Create or join a group"
                      aria-current={path === "/groups/new" ? "page" : undefined}
                      href="/groups/new"
                    >
                      <Plus size={16} aria-hidden="true" />
                    </ReviewLink>
                  }
                />
              </div>
              {availableGroups.map((group) => {
                const href = "/groups/" + group.id;
                return item(
                  href,
                  group.name,
                  <GroupMosaic group={group} printers={data.printers} />,
                  activeDestination === href,
                );
              })}
            </section>
            <section>
              <h2>People</h2>
              {Array.from(peers)
                .filter((id) => id !== viewer)
                .map((id) => {
                  const sharedGroups = availableGroups.filter((g) =>
                    data.printers.some(
                      (p) => p.members.includes(id) && g.printerIds.includes(p.id),
                    ),
                  );
                  const group =
                    sharedGroups.find(
                      (group) => id === personId && "/groups/" + group.id === groupBase,
                    ) ?? sharedGroups[0];
                  const label = data.profiles[id]?.name ?? people[id];
                  return item(
                    "/groups/" + group.id + "/people/" + id,
                    label,
                    <Avatar
                      name={label}
                      image={data.profiles[id]?.avatar}
                      color={data.printers.find((p) => p.members.includes(id))?.color}
                    />,
                    activeDestination === "/groups/" + group.id + "/people/" + id,
                  );
                })}
            </section>
          </>
        )}
      </div>
      <div className="nav-footer">
        {item(
          "/account",
          scenario === "guest" ? "Sign in" : name,
          <Avatar name={name} color={owned[0]?.color} image={data.profiles[viewer]?.avatar} />,
        )}
        <ReviewTools close={close} collapsed={collapsed} />
      </div>
    </nav>
  );
}
export function DesktopNavigation({ initiallyCollapsed }: { initiallyCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie =
      "printswarm-sidebar=" +
      (next ? "collapsed" : "expanded") +
      "; Path=/; Max-Age=31536000; SameSite=Lax";
  }
  return (
    <Sidebar collapsed={collapsed}>
      <Navigation
        collapsed={collapsed}
        toggle={
          <SidebarTrigger
            expanded={!collapsed}
            aria-controls="desktop-navigation"
            onClick={toggleSidebar}
          />
        }
      />
    </Sidebar>
  );
}

export function NavigationTrigger() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // CSS owns the breakpoint. Dismiss a modal drawer when its trigger leaves the layout.
    const observer = new ResizeObserver(() => {
      if (trigger.current && !trigger.current.getClientRects().length) setOpen(false);
    });
    if (trigger.current) observer.observe(trigger.current);
    return () => observer.disconnect();
  }, [open]);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        render={
          <Button
            ref={trigger}
            className="drawer-trigger"
            variant="ghost"
            size="icon"
            aria-label="Open navigation"
          />
        }
      >
        <Menu size={20} />
      </SheetTrigger>
      <SheetContent side="right" className="navigation-sheet">
        <SheetTitle className="sr-only">Navigation</SheetTitle>
        <Navigation close={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}
export function ReviewEnvironment() {
  const { mode, owned, query } = useReview();
  const router = useRouter();
  const path = usePathname();
  const primaryPrinterId = owned[0]?.id;
  useEffect(() => {
    if (mode !== "service") return;
    if (
      /^\/todo(?:\/|$)|^\/groups(?:\/|$)|^\/(group-invites|reply|digest|keepsake)\/|^\/printers\/[^/]+(?:$|\/(?:approvals|booth|camera|todo)(?:\/|$))/.test(
        path,
      )
    ) {
      const id = primaryPrinterId;
      router.replace(reviewHref(id ? "/printers/" + id + "/console" : "/claim/kitchen", query), {
        scroll: false,
      });
    }
  }, [mode, path, primaryPrinterId, query, router]);
  return <span hidden data-viewer-color={owned[0]?.color ?? "blue"} />;
}
function ReviewTools({ close, collapsed }: { close?: () => void; collapsed: boolean }) {
  const { data, viewer, scenario, mode, query } = useReview();
  const path = usePathname();
  const router = useRouter();
  function change(key: string, value: string) {
    let next = path;
    const nextOwned = associatedPrinters(
      data.printers,
      key === "viewer" ? (value as PersonId) : viewer,
      key === "scenario" ? value : scenario,
    );
    if (key === "mode" || (key === "viewer" && /^\/printers\/.+\/(console|connect)$/.test(path))) {
      next = nextOwned[0]
        ? "/printers/" +
          nextOwned[0].id +
          ((key === "mode" ? value : mode) === "service" ? "/console" : "")
        : "/claim/kitchen";
    }
    close?.();
    router.replace(reviewHref(next, query, { [key]: value }), {
      scroll: false,
    });
  }
  function select(label: string, key: string, value: string, options: Record<string, string>) {
    return (
      <label>
        {label}
        <NativeSelect
          aria-label={label}
          value={value}
          onChange={(e) => change(key, e.target.value)}
        >
          {Object.entries(options).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
      </label>
    );
  }
  const fields = (
    <div className="stack compact">
      {select("Viewing as", "viewer", viewer, people)}
      {select("Scenario", "scenario", scenario, reviewScenarios)}
      {select("Mode", "mode", mode, { full: "Full", service: "Service" })}
      <Button variant="ghost" onClick={() => window.location.reload()}>
        <RotateCcw />
        Reset
      </Button>
      <ReviewLink
        href="/review/slips"
        className="nav-item"
        aria-current={path === "/review/slips" ? "page" : undefined}
      >
        <ReceiptText size={18} /> Slip gallery
      </ReviewLink>
    </div>
  );
  if (collapsed)
    return (
      <Popover>
        <SidebarMenuButton
          tooltip="Review tools"
          render={
            <PopoverTrigger
              render={<Button variant="ghost" size="icon" aria-label="Review tools" />}
            >
              <SlidersHorizontal aria-hidden="true" />
            </PopoverTrigger>
          }
        />
        <PopoverContent
          className="review-options review-popover"
          side="right"
          align="end"
          sideOffset={10}
        >
          <PopoverTitle>Review tools</PopoverTitle>
          {fields}
        </PopoverContent>
      </Popover>
    );
  return (
    <Disclosure className="review-options" title="Review tools">
      {fields}
    </Disclosure>
  );
}
