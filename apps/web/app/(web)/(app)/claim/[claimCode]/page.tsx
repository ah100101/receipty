import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { ClaimContent } from "@/components/household/screens";

export const metadata = { title: "Meet your printer" };

type Route = PageProps<"/claim/[claimCode]">;

export default function Page({ params }: Route) {
  return (
    <Workspace>
      <PageHeader title="Meet your printer" />
      <Suspense fallback={<ContentPlaceholder />}>
        <Claim params={params} />
      </Suspense>
    </Workspace>
  );
}

async function Claim({ params }: Pick<Route, "params">) {
  return <ClaimContent id={(await params).claimCode} />;
}
