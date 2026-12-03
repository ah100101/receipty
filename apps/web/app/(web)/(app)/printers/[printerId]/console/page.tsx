import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { PrinterConsoleSkeleton } from "@/components/household/skeletons";
import { PrinterConsoleContent } from "@/components/household/screens";

export const metadata = { title: "Printer console" };

export default function Page({ params }: PageProps<"/printers/[printerId]/console">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Printer console" />
      <Suspense fallback={<PrinterConsoleSkeleton />}>
        <PrinterConsoleContent address={params} />
      </Suspense>
    </Workspace>
  );
}
