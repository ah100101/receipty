import { Suspense } from "react";
import { GroupInviteScreen } from "@/components/household/group-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Group invitation" };

type Route = PageProps<"/group-invites/[groupInviteCode]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <GroupInviteScreen inviteId={(await params).groupInviteCode} />;
}
