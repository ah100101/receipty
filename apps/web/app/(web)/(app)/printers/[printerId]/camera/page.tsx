import { Suspense } from "react";
import { PrinterCameraContent, printerCapturePlace } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { CameraSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Camera" };

export default function Page({ params }: PageProps<"/printers/[printerId]/camera">) {
  const place = printerCapturePlace(params);
  return (
    <Workspace section="printer">
      <PageHeader title="Camera" back={{ display: "label", to: place.then((found) => found.back) }} />
      <Suspense fallback={<CameraSkeleton of="printer" />}>
        <PrinterCameraContent place={place} />
      </Suspense>
    </Workspace>
  );
}
