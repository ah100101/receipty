import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { PrinterSettingsSkeleton } from "@/components/household/skeletons";
import { backToPrinter, PrinterSettingsContent } from "@/components/household/screens";

export const metadata = { title: "Printer settings" };

export default function Page({ params }: PageProps<"/printers/[printerId]/settings">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Printer settings" back={{ display: "mobile-icon", to: backToPrinter(params) }} />
      <Suspense fallback={<PrinterSettingsSkeleton />}>
        <PrinterSettingsContent address={params} />
      </Suspense>
    </Workspace>
  );
}
