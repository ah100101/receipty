import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { AccountContent } from "@/components/household/screens";

export const metadata = { title: "Account" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Account" />
      <Suspense fallback={<ContentPlaceholder />}>
        <AccountContent />
      </Suspense>
    </Workspace>
  );
}
