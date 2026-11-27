import type { ReactNode } from "react";
export function Workspace({ children, rail }: { children: ReactNode; rail?: ReactNode }) {
  return (
    <div className="workspace-grid">
      <div className="main-column">{children}</div>
      {rail && <aside className="rail">{rail}</aside>}
    </div>
  );
}
export function PageHeader({
  title,
  subtitle,
  icon,
  action,
}: {
  title: ReactNode;
  subtitle: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="heading-line">
        {icon}
        <h1>{title}</h1>
      </div>
      <p className="text-meta">{subtitle}</p>
      {action && <div className="header-action">{action}</div>}
    </header>
  );
}
