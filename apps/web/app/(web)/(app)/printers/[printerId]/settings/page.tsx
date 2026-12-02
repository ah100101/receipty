import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { backToPrinter, PrinterSettingsContent } from "@/components/household/screens";

export const metadata = { title: "Printer settings" };

export default function Page({ params }: PageProps<"/printers/[printerId]/settings">) {
  return (
    <Workspace>
      <PageHeader title="Printer settings" back={{ display: "mobile-icon", to: backToPrinter(params) }} />
      <Suspense fallback={<ContentPlaceholder />}>
        <PrinterSettingsContent address={params} />
      </Suspense>
    </Workspace>
  );
}
