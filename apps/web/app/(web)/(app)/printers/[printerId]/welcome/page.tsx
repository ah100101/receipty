import { Suspense } from "react";
import { PrinterScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Meet your printer" };

type Route = PageProps<"/printers/[printerId]/welcome">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Welcome params={params} />
    </Suspense>
  );
}

async function Welcome({ params }: Pick<Route, "params">) {
  return <PrinterScreen id={(await params).printerId} welcome />;
}
