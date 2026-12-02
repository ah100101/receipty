import { Suspense } from "react";
import { PrinterBoothContent } from "@/components/household/booth-screens";
import { printerCapturePlace } from "@/components/household/camera-screens";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Photo Booth" };

export default function Page({ params }: PageProps<"/printers/[printerId]/booth">) {
  const place = printerCapturePlace(params);
  return (
    <Workspace>
      <PageHeader title="Photo Booth" back={{ display: "label", to: place.then((found) => found.back) }} />
      <Suspense fallback={<ContentPlaceholder />}>
        <PrinterBoothContent place={place} />
      </Suspense>
    </Workspace>
  );
}
