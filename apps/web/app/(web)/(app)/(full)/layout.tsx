import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { ToastProvider } from "@/components/ui/toast";
import { fullModeEnabled } from "@/lib/environment";

// Every page under (full)/ belongs to the built-in agent and social app. In service mode they all
// return 404 before rendering a skeleton or running any page queries.
export default function FullModeLayout({ children }: { children: ReactNode }) {
  if (!fullModeEnabled()) notFound();
  return <ToastProvider>{children}</ToastProvider>;
}
