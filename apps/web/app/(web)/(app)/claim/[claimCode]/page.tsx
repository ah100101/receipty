import { Suspense } from "react";
import { ClaimScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Meet your printer" };

type Route = PageProps<"/claim/[claimCode]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Claim params={params} />
    </Suspense>
  );
}

async function Claim({ params }: Pick<Route, "params">) {
  return <ClaimScreen id={(await params).claimCode} />;
}
