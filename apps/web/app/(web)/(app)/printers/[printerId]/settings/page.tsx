import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { PrinterSettingsSkeleton } from "@/components/household/skeletons";
import { PrinterSettingsContent } from "@/components/household/screens";
import { fullModeEnabled } from "@/lib/environment";

export const metadata = { title: "Printer settings" };

export default function Page({ params }: PageProps<"/printers/[printerId]/settings">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Printer settings" />
      <Suspense fallback={<PrinterSettingsSkeleton fullMode={fullModeEnabled()} />}>
        <PrinterSettingsContent address={params} />
      </Suspense>
    </Workspace>
  );
}
