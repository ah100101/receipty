import { Suspense } from "react";
import { GroupInviteScreen } from "@/components/household/group-screens";
import { Workspace } from "@/components/household/page-frame";
import { GroupInviteSkeleton } from "@/components/household/skeletons";

export const metadata = {
  title: "Group invitation",
  description: "You were invited to join a Receipty group.",
};

export default function Page({ params }: PageProps<"/group-invites/[groupInviteCode]">) {
  return (
    <Workspace>
      <Suspense fallback={<GroupInviteSkeleton />}>
        <GroupInviteScreen address={params} />
      </Suspense>
    </Workspace>
  );
}
