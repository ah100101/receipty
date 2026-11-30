import { Suspense } from "react";
import { GroupScreen } from "@/components/household/group-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Group" };

type Route = PageProps<"/groups/[groupId]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <GroupScreen id={(await params).groupId} />;
}
