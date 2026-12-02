import { Suspense } from "react";
import { PrinterCameraContent, printerCapturePlace } from "@/components/household/camera-screens";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Camera" };

export default function Page({ params }: PageProps<"/printers/[printerId]/camera">) {
  const place = printerCapturePlace(params);
  return (
    <Workspace>
      <PageHeader title="Camera" back={{ display: "label", to: place.then((found) => found.back) }} />
      <Suspense fallback={<ContentPlaceholder />}>
        <PrinterCameraContent place={place} />
      </Suspense>
    </Workspace>
  );
}
