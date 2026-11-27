import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { NavigationTrigger } from "./navigation";
import { ReviewLink } from "./review";

export function Workspace({ children }: { children: ReactNode }) {
  return <div className="main-column">{children}</div>;
}

export function PageHeader({
  title,
  icon,
  back,
  action,
  menu,
}: {
  title: ReactNode;
  icon?: ReactNode;
  back?: { href: string; parent: string; showOnDesktop?: boolean };
  action?: ReactNode;
  menu?: ReactNode;
}) {
  return (
    <header
      className={back ? "page-header detail-header" : "page-header"}
      data-desktop-back={back?.showOnDesktop}
    >
      {back && (
        <ReviewLink className="header-back" href={back.href} aria-label={"Back to " + back.parent}>
          <ArrowLeft aria-hidden="true" />
          <span>{back.parent}</span>
        </ReviewLink>
      )}
      {!back && icon}
      <h1>{title}</h1>
      <div className="header-actions">
        {menu && <div className="desktop-context">{menu}</div>}
        {action}
        <NavigationTrigger>{menu}</NavigationTrigger>
      </div>
    </header>
  );
}
