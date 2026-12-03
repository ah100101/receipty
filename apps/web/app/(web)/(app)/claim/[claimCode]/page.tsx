import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { ClaimSkeleton } from "@/components/household/skeletons";
import { ClaimContent } from "@/components/household/screens";

export const metadata = { title: "Meet your printer" };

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
