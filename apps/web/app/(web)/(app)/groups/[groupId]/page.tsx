import { Suspense } from "react";
import { GroupScreen } from "@/components/household/group-screens";
import { PagePlaceholder, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Group" };

type Route = PageProps<"/groups/[groupId]">;

export default function Page(route: Route) {
  return (
    <Workspace>
      <Suspense fallback={<PagePlaceholder />}>
        <Content {...route} />
      </Suspense>
    </Workspace>
  );
}

async function Content({ params, searchParams }: Route) {
  return <GroupScreen address={params} before={(await searchParams).before} />;
}
