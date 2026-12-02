import { Suspense } from "react";
import { ClaimScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Printer invitation" };

type Route = PageProps<"/printers/[printerId]/member-invites/[memberInviteCode]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Invitation params={params} />
    </Suspense>
  );
}

async function Invitation({ params }: Pick<Route, "params">) {
  const { printerId, memberInviteCode } = await params;
  return <ClaimScreen id={memberInviteCode} invitedPrinterId={printerId} />;
}
