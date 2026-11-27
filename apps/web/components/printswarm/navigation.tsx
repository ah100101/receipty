"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  ListTodo,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Printer as PrinterIcon,
  ReceiptText,
  RotateCcw,
  Settings,
} from "lucide-react";
import { Disclosure } from "./disclosure";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, GroupMosaic, PrinterName, PrinterTile } from "./identity";
import { people, ReviewLink, reviewHref, reviewScenarios, useReview } from "./review";
import { associatedPrinters, hasGroupAccess } from "@/lib/prototype/data";
import type { PersonId } from "@/lib/prototype/fixtures";
import type { ReactNode } from "react";

function Navigation({ close }: { close?: () => void }) {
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
  function item(href: string, content: ReactNode, inSection = false) {
    const current = path === href ? "page" : inSection ? "location" : undefined;
    return (
      <ReviewLink
        key={href}
        className="nav-item"
        href={href}
        prefetch={intendedHref === href ? null : false}
        onMouseEnter={() => setIntendedHref(href)}
        onFocus={() => setIntendedHref(href)}
        aria-current={current}
      >
        {content}
      </ReviewLink>
    );
  }
  const availableGroups = data.groups.filter((group) => hasGroupAccess(group, owned));
  const peers = new Set(
    data.printers
      .filter((p) => availableGroups.some((g) => g.printerIds.includes(p.id)))
      .flatMap((p) => p.members),
  );
  return (
    <nav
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
      <div className="nav-body">
        <section>
          <h2>{owned.length > 1 ? "Your printers" : "Your printer"}</h2>
          {owned.map((printer) => {
            const printerPath = "/printers/" + printer.id;
            const isCurrentPrinter = activeDestination === printerPath;
            const settingsPath = printerPath + "/settings";
            const consolePath = printerPath + "/console";
            const inConnections = path === printerPath + "/connect" || path === "/connect/consent";
            const inPrinterTools = path === settingsPath || path === consolePath || inConnections;
            const identity = (
              <>
                <PrinterTile printer={printer} />
                <PrinterName printer={printer} />
              </>
            );
            return (
              <div key={printer.id} className="nav-destination">
                {mode === "service" && isCurrentPrinter ? (
                  <div className="nav-item nav-identity">{identity}</div>
                ) : (
                  item(
                    mode === "service" ? consolePath : printerPath,
                    identity,
                    isCurrentPrinter && !inPrinterTools,
                  )
                )}
                {isCurrentPrinter && (
                  <div className="nav-children">
                    {item(
                      settingsPath,
                      <>
                        <Settings aria-hidden="true" />
                        Printer settings
                      </>,
                    )}
                    {item(
                      consolePath,
                      <>
                        <PrinterIcon aria-hidden="true" />
                        Printer console
                      </>,
                      inConnections,
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {!owned.length && item("/claim/kitchen", "Claim a printer")}
        </section>
        {mode !== "service" && (
          <>
            {owned.length > 0 &&
              item(
                "/todo",
                <>
                  <ListTodo aria-hidden="true" />
                  To-do
                </>,
                isList,
              )}
            <section>
              <div className="nav-label">
                <h2>Groups</h2>
                <ReviewLink
                  aria-label="Create or join a group"
                  aria-current={path === "/groups/new" ? "page" : undefined}
                  href="/groups/new"
                >
                  <Plus size={16} />
                </ReviewLink>
              </div>
              {availableGroups.map((group) => {
                const href = "/groups/" + group.id;
                const isCurrentGroup = activeDestination === href;
                return (
                  <div className="nav-destination" key={group.id}>
                    {item(
                      href,
                      <>
                        <GroupMosaic group={group} printers={data.printers} />
                        {group.name}
                      </>,
                      isCurrentGroup && path !== href + "/settings",
                    )}
                    {isCurrentGroup && (
                      <div className="nav-children">
                        {item(
                          href + "/settings",
                          <>
                            <Settings aria-hidden="true" />
                            Group settings
                          </>,
                        )}
                      </div>
                    )}
                  </div>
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
                    <>
                      <Avatar
                        name={label}
                        image={data.profiles[id]?.avatar}
                        color={data.printers.find((p) => p.members.includes(id))?.color}
                      />
                      {label}
                    </>,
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
          <>
            <Avatar name={name} color={owned[0]?.color} image={data.profiles[viewer]?.avatar} />
            {scenario === "guest" ? "Sign in" : name}
          </>,
        )}
        <ReviewTools close={close} />
      </div>
    </nav>
  );
}
export function DesktopNavigation({ initiallyCollapsed }: { initiallyCollapsed: boolean }) {
  const [collapsed, setCollapsed] = useState(initiallyCollapsed);
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <div className="desktop-sidebar" data-collapsed={collapsed}>
      <button
        type="button"
        className="sidebar-toggle"
        title={label}
        aria-label={label}
        aria-controls="desktop-navigation"
        aria-expanded={!collapsed}
        onClick={() => {
          const next = !collapsed;
          setCollapsed(next);
          document.cookie =
            "printswarm-sidebar=" +
            (next ? "collapsed" : "expanded") +
            "; Path=/; Max-Age=31536000; SameSite=Lax";
        }}
      >
        {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
      </button>
      <div id="desktop-navigation" hidden={collapsed}>
        <Navigation />
      </div>
    </div>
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
function ReviewTools({ close }: { close?: () => void }) {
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
  return (
    <Disclosure className="review-options" title="Review tools">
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
    </Disclosure>
  );
}
