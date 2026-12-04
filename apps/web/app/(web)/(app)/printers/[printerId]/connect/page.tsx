import { Suspense } from "react";
import { deferredBack } from "@/components/household/back-link";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { ConnectSkeleton } from "@/components/household/skeletons";
import { ConnectContent } from "@/components/household/screens";

export const metadata = { title: "Manage connections" };

export default function Page({ params }: PageProps<"/printers/[printerId]/connect">) {
  return (
    <Workspace section="printer">
      <PageHeader
        title="Manage connections"
        back={deferredBack("mobile-icon", async () => ({
          href: `/printers/${(await params).printerId}/console`,
          parent: "Printer console",
        }))}
      />
      <Suspense fallback={<ConnectSkeleton />}>
        <ConnectContent address={params} />
      </Suspense>
    </Workspace>
  );
}
