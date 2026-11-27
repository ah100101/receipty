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
  back?: { href: string; parent: string };
  menu?: ReactNode;
}) {
  return (
    <header className={back ? "page-header detail-header" : "page-header"}>
      {back && (
        <ReviewLink className="header-back" href={back.href} aria-label={"Back to " + back.parent}>
          <ArrowLeft aria-hidden="true" />
          <span>{back.parent}</span>
        </ReviewLink>
      )}
      {!back && icon}
      <h1>{title}</h1>
      <NavigationTrigger>{menu}</NavigationTrigger>
    </header>
  );
}
