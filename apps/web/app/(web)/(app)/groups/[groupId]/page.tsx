import { Suspense } from "react";
import { GroupScreen } from "@/components/household/group-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Group" };

type Route = PageProps<"/groups/[groupId]">;

export default function Page(route: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content {...route} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Route) {
  return <GroupScreen id={(await params).groupId} before={(await searchParams).before} />;
}
