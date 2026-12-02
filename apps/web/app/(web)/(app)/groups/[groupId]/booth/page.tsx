import { Suspense } from "react";
import { GroupBoothContent } from "@/components/household/booth-screens";
import { groupCapturePlace } from "@/components/household/camera-screens";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Photo Booth" };

export default function Page({ params, searchParams }: PageProps<"/groups/[groupId]/booth">) {
  const place = groupCapturePlace(params, searchParams);
  return (
    <Workspace>
      <PageHeader title="Photo Booth" back={{ display: "label", to: place.then((found) => found.back) }} />
      <Suspense fallback={<ContentPlaceholder />}>
        <GroupBoothContent place={place} />
      </Suspense>
    </Workspace>
  );
}
