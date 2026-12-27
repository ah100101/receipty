import { Suspense } from "react";
import { GroupScreen } from "@/components/household/group-screens";
import { Workspace } from "@/components/household/page-frame";
import { FeedSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Group" };

type Route = PageProps<"/groups/[groupId]">;

export default function Page(route: Route) {
  return (
    <Workspace>
      <Suspense fallback={<FeedSkeleton of="group" />}>
        <Content {...route} />
      </Suspense>
    </Workspace>
  );
}

async function Content({ params, searchParams }: Route) {
  const query = await searchParams;
  return <GroupScreen address={params} before={query.before} toPrinter={query.toPrinter} />;
}
