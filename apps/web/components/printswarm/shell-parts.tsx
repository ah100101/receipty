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
  menu,
}: {
  title: ReactNode;
  icon?: ReactNode;
  back?: { href: string; label: string };
  menu?: ReactNode;
}) {
  return (
    <header className="page-header">
      {back && (
        <ReviewLink
          className="header-back"
          href={back.href}
          aria-label={back.label}
          title={back.label}
        >
          <ArrowLeft aria-hidden="true" />
        </ReviewLink>
      )}
      {!back && icon}
      <h1>{title}</h1>
      <NavigationTrigger>{menu}</NavigationTrigger>
    </header>
  );
}
