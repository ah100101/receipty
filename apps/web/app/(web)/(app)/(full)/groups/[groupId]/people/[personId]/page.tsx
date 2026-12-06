import { Suspense } from "react";
import { GroupPersonScreen } from "@/components/household/group-screens";
import { Workspace } from "@/components/household/page-frame";
import { FeedSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Receipts with one person" };

type Route = PageProps<"/groups/[groupId]/people/[personId]">;

export default function Page(route: Route) {
  return (
    <Workspace>
      <Suspense fallback={<FeedSkeleton of="person" />}>
        <Content {...route} />
      </Suspense>
    </Workspace>
  );
}

async function Content({ params, searchParams }: Route) {
  return <GroupPersonScreen address={params} before={(await searchParams).before} />;
}
