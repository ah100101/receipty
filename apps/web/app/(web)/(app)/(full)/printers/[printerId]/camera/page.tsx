import { Suspense } from "react";
import { deferredBack } from "@/components/household/back-link";
import { PrinterCameraContent, printerCapturePlace } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { CameraSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Camera" };

export default function Page({ params }: PageProps<"/printers/[printerId]/camera">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Camera" back={deferredBack("label", async () => (await printerCapturePlace(params)).back)} />
      <Suspense fallback={<CameraSkeleton of="printer" />}>
        <PrinterCameraContent address={params} />
      </Suspense>
    </Workspace>
  );
}
