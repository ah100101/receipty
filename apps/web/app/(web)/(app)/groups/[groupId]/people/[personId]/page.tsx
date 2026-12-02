import { Suspense } from "react";
import { GroupPersonScreen } from "@/components/household/group-screens";
import { PagePlaceholder, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Slips with one person" };

type Route = PageProps<"/groups/[groupId]/people/[personId]">;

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
  return <GroupPersonScreen address={params} before={(await searchParams).before} />;
}
