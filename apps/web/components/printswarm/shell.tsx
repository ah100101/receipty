import type { ReactNode } from "react";
import { Navigation, PhoneShell, ReviewBar } from "./navigation";
import { Toaster } from "@/components/ui/sonner";
export function AppShell({ children }: { children: ReactNode }) {
  return <div className="app-shell"><a className="skip" href="#main">Skip to content</a><aside className="sidebar"><Navigation /></aside><main id="main" tabIndex={-1} className="workspace"><PhoneShell />{children}</main><ReviewBar /><Toaster theme="light" position="top-center" /></div>;
}
export function Workspace({ children, rail }: { children: ReactNode; rail?: ReactNode }) {
  return <div className="workspace-grid"><div className="main-column">{children}</div>{rail && <aside className="rail">{rail}</aside>}</div>;
}
export function PageHeader({ title, subtitle, icon, action }: { title: ReactNode; subtitle: ReactNode; icon?: ReactNode; action?: ReactNode }) {
  return <header className="page-header"><div className="heading-line">{icon}<h1>{title}</h1></div><p className="text-meta">{subtitle}</p>{action && <div className="header-action">{action}</div>}</header>;
}
