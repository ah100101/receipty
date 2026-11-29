import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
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
}: {
  title: ReactNode;
  icon?: ReactNode;
  back?: { href: string; parent: string; display?: "mobile-icon" | "icon" };
  action?: ReactNode;
}) {
  return (
    <header className={back && !back.display ? "page-header detail-header" : "page-header"}>
      {back && (
        <ReviewLink
          className="header-back"
          data-display={back.display}
          href={back.href}
          aria-label={"Back to " + back.parent}
          title={"Back to " + back.parent}
        >
          <ArrowLeft aria-hidden="true" />
          {!back.display && <span>{back.parent}</span>}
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
}: {
  printer: Printer;
  section: "chat" | "settings";
  serviceMode?: boolean;
  action?: ReactNode;
}) {
  if (section === "chat")
    return (
      <PageHeader icon={<PrinterTile size={40} printer={printer} />} title={<PrinterName printer={printer} />} action={action} />
    );
  const base = "/printers/" + printer.id;
  const parent = serviceMode
    ? { href: base + "/console", parent: "Printer console" }
    : { href: base, parent: printer.name };
  return <PageHeader title="Printer settings" back={{ ...parent, display: "mobile-icon" }} />;
}
