import { Suspense } from "react";
import { GroupBoothScreen } from "@/components/household/booth-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Photo Booth" };

type Route = PageProps<"/groups/[groupId]/booth">;

export default function Page(route: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content {...route} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Route) {
  return <GroupBoothScreen groupId={(await params).groupId} to={(await searchParams).to} />;
}
