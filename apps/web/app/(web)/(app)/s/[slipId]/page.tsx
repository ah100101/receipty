import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { SlipPageSkeleton } from "@/components/household/skeletons";
import { SlipPageContent } from "@/components/household/slip-screens";

export const metadata = {
  title: "Receipt",
  description: "Open a printed Receipty receipt.",
};

export default function Page({ params }: PageProps<"/s/[slipId]">) {
  return (
    <Workspace>
      <PageHeader title="Receipt" />
      <Suspense fallback={<SlipPageSkeleton />}>
        <SlipPageContent address={params} />
      </Suspense>
    </Workspace>
  );
}
