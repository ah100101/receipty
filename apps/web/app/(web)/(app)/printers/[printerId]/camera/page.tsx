import { Suspense } from "react";
import { PrinterCameraScreen } from "@/components/household/camera-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Camera" };

type Route = PageProps<"/printers/[printerId]/camera">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <PrinterCameraScreen printerId={(await params).printerId} />;
}
