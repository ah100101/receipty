import { NavigationTrigger } from "./navigation";
import type { ReactNode } from "react";
export function Workspace({ children }: { children: ReactNode }) {
  return <div className="main-column">{children}</div>;
}
export function PageHeader({
  title,
  subtitle,
  icon,
  action,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <NavigationTrigger />
      <div className="heading-text">
        <div className="heading-line">
          {icon}
          <h1>{title}</h1>
        </div>
        {subtitle && <p className="text-meta">{subtitle}</p>}
      </div>
      {action && <div className="header-action">{action}</div>}
    </header>
  );
}
