import { connection } from "next/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/printswarm/shell";
import { prototypeEnabled } from "@/lib/printer-environment";

export default async function Layout({ children }: { children: ReactNode }) {
  await connection();
  return prototypeEnabled() ? <AppShell>{children}</AppShell> : children;
}
