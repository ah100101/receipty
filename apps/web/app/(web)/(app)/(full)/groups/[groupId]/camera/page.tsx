import { Suspense } from "react";
import { deferredBack } from "@/components/household/back-link";
import { GroupCameraContent, groupCapturePlace } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { CameraSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Camera" };

export default function Page({ params, searchParams }: PageProps<"/groups/[groupId]/camera">) {
  return (
    <Workspace>
      <PageHeader title="Camera" back={deferredBack("label", async () => (await groupCapturePlace(params, searchParams)).back)} />
      <Suspense fallback={<CameraSkeleton of="group" />}>
        <GroupCameraContent address={params} search={searchParams} />
      </Suspense>
    </Workspace>
  );
}
