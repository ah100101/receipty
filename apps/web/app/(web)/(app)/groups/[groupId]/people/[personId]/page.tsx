import { Suspense } from "react";
import { GroupPersonScreen } from "@/components/household/group-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Slips with one person" };

type Route = PageProps<"/groups/[groupId]/people/[personId]">;

export default function Page(route: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content {...route} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Route) {
  const { groupId, personId } = await params;
  return <GroupPersonScreen groupId={groupId} personId={personId} before={(await searchParams).before} />;
}
