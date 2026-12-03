import { Suspense } from "react";
import { PrinterBoothContent } from "@/components/household/booth-screens";
import { printerCapturePlace } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { BoothSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Photo Booth" };

export default function Page({ params }: PageProps<"/printers/[printerId]/booth">) {
  const place = printerCapturePlace(params);
  return (
    <Workspace section="printer">
      <PageHeader title="Photo Booth" back={{ display: "label", to: place.then((found) => found.back) }} />
      <Suspense fallback={<BoothSkeleton />}>
        <PrinterBoothContent place={place} />
      </Suspense>
    </Workspace>
  );
}
