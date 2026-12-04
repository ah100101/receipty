import { Suspense } from "react";
import { deferredBack } from "@/components/household/back-link";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { PrinterSettingsSkeleton } from "@/components/household/skeletons";
import { backToPrinter, PrinterSettingsContent } from "@/components/household/screens";
import { fullModeEnabled } from "@/lib/environment";

export const metadata = { title: "Printer settings" };

export default function Page({ params }: PageProps<"/printers/[printerId]/settings">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Printer settings" back={deferredBack("mobile-icon", () => backToPrinter(params))} />
      <Suspense fallback={<PrinterSettingsSkeleton fullMode={fullModeEnabled()} />}>
        <PrinterSettingsContent address={params} />
      </Suspense>
    </Workspace>
  );
}
