import { Suspense } from "react";
import { GroupSettingsScreen } from "@/components/household/group-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Group settings" };

type Route = PageProps<"/groups/[groupId]/settings">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <GroupSettingsScreen id={(await params).groupId} />;
}
