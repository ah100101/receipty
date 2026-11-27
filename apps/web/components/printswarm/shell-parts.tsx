import type { ReactNode } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { NavigationTrigger } from "./navigation";
import { ReviewLink } from "./review";
import type { Printer } from "@/lib/prototype/fixtures";
import { PrinterName, PrinterTile } from "./identity";

export function Workspace({ children }: { children: ReactNode }) {
  return <div className="main-column">{children}</div>;
}

export function PageHeader({
  title,
  icon,
  back,
  action,
  desktopTrail,
}: {
  title: ReactNode;
  icon?: ReactNode;
  back?: { href: string; parent: string };
  action?: ReactNode;
  desktopTrail?: ReactNode;
}) {
  return (
    <header className={back ? "page-header detail-header" : "page-header"}>
      {desktopTrail && <div className="desktop-trail">{desktopTrail}</div>}
      {back && (
        <ReviewLink className="header-back" href={back.href} aria-label={"Back to " + back.parent}>
          <ArrowLeft aria-hidden="true" />
          <span>{back.parent}</span>
        </ReviewLink>
      )}
      {!back && icon}
      <h1>{title}</h1>
      <div className="header-actions">
        {action}
        <NavigationTrigger />
      </div>
    </header>
  );
}

export function PrinterPageHeader({
  printer,
  section,
  serviceMode,
  action,
  held = false,
}: {
  printer: Printer;
  section: "chat" | "settings" | "console" | "connections" | "consent";
  serviceMode?: boolean;
  action?: ReactNode;
  held?: boolean;
}) {
  const base = "/printers/" + printer.id;
  const tile = <PrinterTile size={40} printer={printer} held={held} />;
  const name = <PrinterName printer={printer} />;
  if (section === "chat") return <PageHeader icon={tile} title={name} action={action} />;

  const consolePath = base + "/console";
  const parent =
    section === "consent"
      ? { href: base + "/connect", parent: "Manage connections" }
      : section === "connections" || serviceMode
        ? { href: consolePath, parent: "Printer console" }
        : { href: base, parent: printer.name };
  const title = {
    settings: "Printer settings",
    console: "Printer console",
    connections: "Manage connections",
    consent: "Connect Claude Code",
  }[section];
  return (
    <PageHeader
      title={title}
      icon={tile}
      back={section === "console" ? undefined : parent}
      desktopTrail={
        <>
          <span className="trail-printer">
            {tile}
            {name}
          </span>
          <ChevronRight aria-hidden="true" />
          {(section === "connections" || section === "consent") && (
            <>
              <ReviewLink href={parent.href} aria-label={"Back to " + parent.parent}>
                {parent.parent}
              </ReviewLink>
              <ChevronRight aria-hidden="true" />
            </>
          )}
        </>
      }
    />
  );
}
