import { Suspense } from "react";
import { GroupEntryContent } from "@/components/household/group-screens";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { GroupEntrySkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Groups" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Groups" />
      <Suspense fallback={<GroupEntrySkeleton />}>
        <GroupEntryContent />
      </Suspense>
    </Workspace>
  );
}
