import { Suspense } from "react";
import { GroupInviteScreen } from "@/components/household/group-screens";
import { PagePlaceholder, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Group invitation" };

export default function Page({ params }: PageProps<"/group-invites/[groupInviteCode]">) {
  return (
    <Workspace>
      <Suspense fallback={<PagePlaceholder />}>
        <GroupInviteScreen address={params} />
      </Suspense>
    </Workspace>
  );
}
