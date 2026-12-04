import { Suspense } from "react";
import { deferredBack } from "@/components/household/back-link";
import { PrinterBoothContent } from "@/components/household/booth-screens";
import { printerCapturePlace } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { BoothSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Photo Booth" };

export default function Page({ params }: PageProps<"/printers/[printerId]/booth">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Photo Booth" back={deferredBack("label", async () => (await printerCapturePlace(params)).back)} />
      <Suspense fallback={<BoothSkeleton />}>
        <PrinterBoothContent address={params} />
      </Suspense>
    </Workspace>
  );
}
