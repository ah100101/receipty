import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { ClaimContent } from "@/components/household/screens";

export const metadata = { title: "Printer invitation" };

type Route = PageProps<"/printers/[printerId]/member-invites/[memberInviteCode]">;

export default function Page({ params }: Route) {
  return (
    <Workspace>
      <PageHeader title="Printer invitation" />
      <Suspense fallback={<ContentPlaceholder />}>
        <Invitation params={params} />
      </Suspense>
    </Workspace>
  );
}

async function Invitation({ params }: Pick<Route, "params">) {
  const { printerId, memberInviteCode } = await params;
  return <ClaimContent id={memberInviteCode} invitedPrinterId={printerId} />;
}
