import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { ClaimSkeleton } from "@/components/household/skeletons";
import { ClaimContent } from "@/components/household/screens";

export const metadata = {
  title: "Printer invitation",
  description: "You were invited to share a Receipty printer.",
};

type Route = PageProps<"/printers/[printerId]/member-invites/[memberInviteCode]">;

export default function Page({ params }: Route) {
  return (
    <Workspace>
      <PageHeader title="Printer invitation" />
      <Suspense fallback={<ClaimSkeleton invitation />}>
        <Invitation params={params} />
      </Suspense>
    </Workspace>
  );
}

async function Invitation({ params }: Pick<Route, "params">) {
  const { printerId, memberInviteCode } = await params;
  return <ClaimContent id={memberInviteCode} invitedPrinterId={printerId} />;
}
