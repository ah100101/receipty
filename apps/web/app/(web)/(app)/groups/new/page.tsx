import { Suspense } from "react";
import { GroupEntryContent } from "@/components/household/group-screens";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Groups" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Groups" />
      <Suspense fallback={<ContentPlaceholder />}>
        <GroupEntryContent />
      </Suspense>
    </Workspace>
  );
}
