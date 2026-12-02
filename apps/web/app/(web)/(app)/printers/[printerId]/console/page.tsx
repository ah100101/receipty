import { Suspense } from "react";
import { PrinterScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Printer console" };

type Route = PageProps<"/printers/[printerId]/console">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Console params={params} />
    </Suspense>
  );
}

async function Console({ params }: Pick<Route, "params">) {
  return <PrinterScreen id={(await params).printerId} />;
}
