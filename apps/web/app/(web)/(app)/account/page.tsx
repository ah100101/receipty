import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { AccountSkeleton } from "@/components/household/skeletons";
import { AccountContent } from "@/components/household/screens";
import { fullModeEnabled, pushNotificationKeys } from "@/lib/environment";

export const metadata = { title: "Account" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Account" />
      <Suspense
        fallback={
          <AccountSkeleton
            fullMode={fullModeEnabled()}
            notificationsEnabled={fullModeEnabled() && Boolean(pushNotificationKeys())}
          />
        }
      >
        <AccountContent />
      </Suspense>
    </Workspace>
  );
}
