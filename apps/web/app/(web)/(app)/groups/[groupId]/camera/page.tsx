import { Suspense } from "react";
import { GroupCameraContent, groupCapturePlace } from "@/components/household/camera-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { CameraSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Camera" };

export default function Page({ params, searchParams }: PageProps<"/groups/[groupId]/camera">) {
  const place = groupCapturePlace(params, searchParams);
  return (
    <Workspace>
      <PageHeader title="Camera" back={{ display: "label", to: place.then((found) => found.back) }} />
      <Suspense fallback={<CameraSkeleton of="group" />}>
        <GroupCameraContent place={place} />
      </Suspense>
    </Workspace>
  );
}
