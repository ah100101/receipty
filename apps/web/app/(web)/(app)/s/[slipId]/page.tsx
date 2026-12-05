import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { SlipPageSkeleton } from "@/components/household/skeletons";
import { SlipPageContent } from "@/components/household/slip-screens";

export const metadata = {
  title: "Slip",
  description: "Open a printed Receipty slip.",
};

export default function Page({ params }: PageProps<"/s/[slipId]">) {
  return (
    <Workspace>
      <PageHeader title="Slip" />
      <Suspense fallback={<SlipPageSkeleton />}>
        <SlipPageContent address={params} />
      </Suspense>
    </Workspace>
  );
}
