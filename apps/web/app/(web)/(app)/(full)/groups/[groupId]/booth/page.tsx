import { Suspense } from "react";
import { deferredBack } from "@/components/household/back-link";
import { GroupBoothContent } from "@/components/household/booth-screens";
import { groupCapturePlace } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { BoothSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Photo Booth" };

export default function Page({ params, searchParams }: PageProps<"/groups/[groupId]/booth">) {
  return (
    <Workspace>
      <PageHeader title="Photo Booth" back={deferredBack("label", async () => (await groupCapturePlace(params, searchParams)).back)} />
      <Suspense fallback={<BoothSkeleton />}>
        <GroupBoothContent address={params} search={searchParams} />
      </Suspense>
    </Workspace>
  );
}
