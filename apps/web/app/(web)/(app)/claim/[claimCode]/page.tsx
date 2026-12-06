import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { ClaimSkeleton } from "@/components/household/skeletons";
import { ClaimContent } from "@/components/household/screens";

export const metadata = {
  title: "Meet your printer",
  description: "Scan or open your claim receipt to name your personal paper agent and save a passkey.",
};

type Route = PageProps<"/claim/[claimCode]">;

export default function Page({ params }: Route) {
  return (
    <Workspace>
      <PageHeader title="Meet your printer" />
      <Suspense fallback={<ClaimSkeleton invitation={false} />}>
        <Claim params={params} />
      </Suspense>
    </Workspace>
  );
}

async function Claim({ params }: Pick<Route, "params">) {
  return <ClaimContent id={(await params).claimCode} />;
}
