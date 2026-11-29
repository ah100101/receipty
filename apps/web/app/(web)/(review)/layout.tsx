import { requirePrototype } from "@/lib/prototype/route";
import type { ReactNode } from "react";
import { AppShell } from "@/components/printswarm/shell";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export default async function ReviewLayout({ children }: { children: ReactNode }) {
  await requirePrototype();
  return <AppShell>{children}</AppShell>;
}
