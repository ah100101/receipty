import { Suspense } from "react";
import { PagePlaceholder, Workspace } from "@/components/household/page-frame";
import { ClaimScreen } from "@/components/household/screens";

export const metadata = { title: "Printer invitation" };

type Route = PageProps<"/printers/[printerId]/member-invites/[memberInviteCode]">;

export default function Page({ params }: Route) {
  return (
    <Workspace>
      <Suspense fallback={<PagePlaceholder />}>
        <Invitation params={params} />
      </Suspense>
    </Workspace>
  );
}

async function Invitation({ params }: Pick<Route, "params">) {
  const { printerId, memberInviteCode } = await params;
  return <ClaimScreen id={memberInviteCode} invitedPrinterId={printerId} />;
}
