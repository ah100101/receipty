import { Suspense } from "react";
import { KeepsakeContent } from "@/components/household/booth-screens";
import { KeepsakeSkeleton } from "@/components/household/skeletons";
import { PageHeader, Workspace } from "@/components/household/page-frame";

export const metadata = {
  title: "Booth keepsake",
  description: "View and download a Receipty Photo Booth keepsake.",
};

export default function Page({ params }: PageProps<"/keepsake/[keepsakeId]">) {
  return (
    <Workspace>
      <PageHeader title="Booth keepsake" />
      <Suspense
        fallback={
          <div className="content stack">
            <KeepsakeSkeleton />
          </div>
        }
      >
        <KeepsakeContent address={params} />
      </Suspense>
    </Workspace>
  );
}
