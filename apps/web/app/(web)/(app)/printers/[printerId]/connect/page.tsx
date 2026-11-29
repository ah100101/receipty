import { Suspense } from "react";
import { ConnectScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Connect a script" };

type Route = PageProps<"/printers/[printerId]/connect">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Connect params={params} />
    </Suspense>
  );
}

async function Connect({ params }: Pick<Route, "params">) {
  return <ConnectScreen id={(await params).printerId} />;
}
