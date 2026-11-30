import { Suspense } from "react";
import { GroupCameraScreen } from "@/components/household/camera-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Camera" };

type Route = PageProps<"/groups/[groupId]/camera">;

export default function Page(route: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content {...route} />
    </Suspense>
  );
}

async function Content({ params, searchParams }: Route) {
  return <GroupCameraScreen groupId={(await params).groupId} to={(await searchParams).to} />;
}
