"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Menu, Plus, Printer as PrinterIcon, ReceiptText, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, GroupMosaic, PrinterName, PrinterTile } from "./identity";
import { people, ReviewLink, reviewHref, reviewScenarios, useReview } from "./review";
import { associatedPrinters, hasGroupAccess } from "@/lib/prototype/data";
import type { PersonId } from "@/lib/prototype/fixtures";
import type { ReactNode } from "react";

function Navigation({ close }: { close?: () => void }) {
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
export function NavigationTrigger() {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button variant="ghost" size="icon" aria-label="Open navigation" />}>
        <Menu size={20} />
      </SheetTrigger>
      <SheetContent side="left" className="navigation-sheet">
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
    <details className="review-options">
      <summary>Review tools</summary>
      <div className="stack compact">
        {select("Viewing as", "viewer", viewer, people)}
        {select("Scenario", "scenario", scenario, reviewScenarios)}
        {select("Mode", "mode", mode, { full: "Full", service: "Service" })}
        <Button variant="ghost" onClick={() => window.location.reload()}>
          <RotateCcw />
          Reset
        </Button>
        <ReviewLink href="/review/slips" className="nav-item" onClick={close}>
          <ReceiptText size={18} /> Slip gallery
        </ReviewLink>
      </div>
    </details>
  );
}
