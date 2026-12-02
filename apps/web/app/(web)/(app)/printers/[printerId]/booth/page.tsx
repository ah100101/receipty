import { Suspense } from "react";
import { PrinterBoothScreen } from "@/components/household/booth-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Photo Booth" };

type Route = PageProps<"/printers/[printerId]/booth">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <PrinterBoothScreen printerId={(await params).printerId} />;
}
