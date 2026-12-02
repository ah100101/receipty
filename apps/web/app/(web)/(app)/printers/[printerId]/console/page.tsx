import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { PrinterConsoleContent } from "@/components/household/screens";

export const metadata = { title: "Printer console" };

export default function Page({ params }: PageProps<"/printers/[printerId]/console">) {
  return (
    <Workspace>
      <PageHeader title="Printer console" />
      <Suspense fallback={<ContentPlaceholder />}>
        <PrinterConsoleContent address={params} />
      </Suspense>
    </Workspace>
  );
}
