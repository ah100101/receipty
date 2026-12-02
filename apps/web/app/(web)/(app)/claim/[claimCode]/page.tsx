import { Suspense } from "react";
import { PagePlaceholder, Workspace } from "@/components/household/page-frame";
import { ClaimScreen } from "@/components/household/screens";

export const metadata = { title: "Meet your printer" };

type Route = PageProps<"/claim/[claimCode]">;

export default function Page({ params }: Route) {
  return (
    <Workspace>
      <Suspense fallback={<PagePlaceholder />}>
        <Claim params={params} />
      </Suspense>
    </Workspace>
  );
}

async function Claim({ params }: Pick<Route, "params">) {
  return <ClaimScreen id={(await params).claimCode} />;
}
