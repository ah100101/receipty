import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { PrinterWelcomeSkeleton } from "@/components/household/skeletons";
import { PrinterWelcomeContent } from "@/components/household/screens";
import { fullModeEnabled } from "@/lib/environment";

export const metadata = { title: "Make this printer yours" };

export default function Page({ params }: PageProps<"/printers/[printerId]/welcome">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Make this printer yours" />
      <Suspense fallback={<PrinterWelcomeSkeleton fullMode={fullModeEnabled()} />}>
        <PrinterWelcomeContent address={params} />
      </Suspense>
    </Workspace>
  );
}
