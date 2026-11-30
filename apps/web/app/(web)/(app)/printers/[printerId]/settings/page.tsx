import { Suspense } from "react";
import { PrinterSettingsScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Printer settings" };

type Route = PageProps<"/printers/[printerId]/settings">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Settings params={params} />
    </Suspense>
  );
}

async function Settings({ params }: Pick<Route, "params">) {
  return <PrinterSettingsScreen id={(await params).printerId} />;
}
