"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  Cable,
  ChevronLeft,
  ChevronDown,
  Menu,
  Plus,
  Printer as PrinterIcon,
  ReceiptText,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, GroupMosaic, PrinterName, PrinterTile } from "./identity";
import { people, ReviewLink, reviewHref, reviewScenarios, useReview } from "./review";
import { associatedPrinters, hasGroupAccess } from "@/lib/prototype/data";
import type { PersonId } from "@/lib/prototype/fixtures";
import type { ReactNode } from "react";

export function Navigation({ close }: { close?: () => void }) {
  const { data, viewer, mode, owned, name, scenario } = useReview();
  const path = usePathname();
  function item(href: string, content: ReactNode) {
    return (
      <ReviewLink
        key={href}
        className="nav-item"
        href={href}
        aria-current={path === href ? "page" : undefined}
        onClick={close}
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
    <nav aria-label="Workspace">
      <div className="brand">
        <PrinterIcon size={25} strokeWidth={2.25} />
        Printswarm
      </div>
      <div className="nav-body">
        <section>
          <h2>Your printer</h2>
          {owned.map((p) =>
            item(
              "/printers/" + p.id + (mode === "service" ? "/console" : ""),
              <>
                <PrinterTile printer={p} />
                <PrinterName printer={p} />
              </>,
            ),
          )}
          {!owned.length && item("/claim/kitchen", "Claim a printer")}
        </section>
        {mode !== "service" && (
          <>
            <section>
              <div className="nav-label">
                <h2>Groups</h2>
                <ReviewLink aria-label="Create a group" href="/groups/new" onClick={close}>
                  <Plus size={16} />
                </ReviewLink>
              </div>
              {availableGroups.map((g) =>
                item(
                  "/groups/" + g.id,
                  <>
                    <GroupMosaic group={g} printers={data.printers} />
                    {g.name}
                  </>,
                ),
              )}
            </section>
            <section>
              <h2>People</h2>
              {Array.from(peers)
                .filter((id) => id !== viewer)
                .map((id) => {
                  const group = availableGroups.find((g) =>
                    data.printers.some(
                      (p) => p.members.includes(id) && g.printerIds.includes(p.id),
                    ),
                  )!;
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
                  );
                })}
            </section>
          </>
        )}
      </div>
      <div className="nav-footer">
        {owned[0] &&
          item(
            "/printers/" + owned[0].id + "/connect",
            <>
              <Cable size={20} />
              Connect my agent
            </>,
          )}
        {item(
          "/review/slips",
          <>
            <ReceiptText size={20} />
            Slip gallery
          </>,
        )}
        {item(
          "/account",
          <>
            <Avatar name={name} color={owned[0]?.color} image={data.profiles[viewer]?.avatar} />
            {scenario === "guest" ? "Sign in" : name}
          </>,
        )}
      </div>
    </nav>
  );
}
export function PhoneShell() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const { owned, mode } = useReview();
  const root = owned[0]
    ? "/printers/" + owned[0].id + (mode === "service" ? "/console" : "")
    : "/account";
  const parent =
    path.replace(
      /\/(people|approvals|member-invites)\/[^/]+$|\/(booth|camera|connect|settings|welcome|todo)$/,
      "",
    ) || root;
  const back = parent === path ? root : parent;
  return (
    <div className="phone-shell">
      {back !== path && (
        <ReviewLink className="phone-back" href={back} aria-label="Back to destination">
          <ChevronLeft size={20} />
        </ReviewLink>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger
          render={<Button variant="outline" size="icon" aria-label="Open navigation" />}
        >
          <Menu />
        </SheetTrigger>
        <SheetContent side="left" className="mobile-nav">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <Navigation close={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <span className="brand">
        <PrinterIcon size={19} />
        Printswarm
      </span>
    </div>
  );
}
export function ReviewBar() {
  const { data, viewer, scenario, mode, owned, query } = useReview();
  const router = useRouter();
  const path = usePathname();
  const primaryPrinterId = owned[0]?.id;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (mode !== "service") return;
    if (
      /^\/groups(?:\/|$)|^\/(group-invites|reply|digest|keepsake)\/|^\/printers\/[^/]+(?:$|\/(?:approvals|booth|camera|todo)(?:\/|$))/.test(
        path,
      )
    ) {
      const id = primaryPrinterId;
      router.replace(reviewHref(id ? "/printers/" + id + "/console" : "/claim/kitchen", query), {
        scroll: false,
      });
    }
  }, [mode, path, primaryPrinterId, query, router]);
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
    router.replace(reviewHref(next, query, { [key]: value }), { scroll: false });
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
    <footer
      className="review-bar"
      data-expanded={expanded}
      data-viewer-color={owned[0]?.color ?? "blue"}
      aria-label="Prototype review"
    >
      <Button
        variant="ghost"
        className="review-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <SlidersHorizontal size={16} />
        Review tools
        <span className="text-meta">
          {people[viewer]} · {mode === "service" ? "Service" : "Full"}
        </span>
        <ChevronDown size={16} />
      </Button>
      <span className="review-label">
        <SlidersHorizontal size={16} />
        Review tools
      </span>
      {select("Viewing as", "viewer", viewer, people)}
      {select("Scenario", "scenario", scenario, reviewScenarios)}
      {select("Mode", "mode", mode, { full: "Full", service: "Service" })}
      <Button variant="ghost" onClick={() => window.location.reload()}>
        <RotateCcw />
        Reset
      </Button>
    </footer>
  );
}
