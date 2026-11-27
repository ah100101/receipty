import { requirePrototype } from "@/lib/prototype/route";
import type { ReactNode } from "react";
import { AppShell } from "@/components/printswarm/shell";
export default async function ReviewLayout({ children }: { children: ReactNode }) {
  await requirePrototype();
  return <AppShell>{children}</AppShell>;
}
