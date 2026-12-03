import { Suspense } from "react";
import { backToGroup, GroupSettingsContent } from "@/components/household/group-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { GroupSettingsSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Group settings" };

export default function Page({ params }: PageProps<"/groups/[groupId]/settings">) {
  return (
    <Workspace>
      <PageHeader title="Group settings" back={{ display: "mobile-icon", to: backToGroup(params) }} />
      <Suspense fallback={<GroupSettingsSkeleton />}>
        <GroupSettingsContent address={params} />
      </Suspense>
    </Workspace>
  );
}
