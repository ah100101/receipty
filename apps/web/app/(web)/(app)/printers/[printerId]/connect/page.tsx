import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { ConnectSkeleton } from "@/components/household/skeletons";
import { ConnectContent } from "@/components/household/screens";

export const metadata = { title: "Manage connections" };

export default function Page({ params }: PageProps<"/printers/[printerId]/connect">) {
  const backToConsole = params.then(({ printerId }) => ({ href: `/printers/${printerId}/console`, parent: "Printer console" }));
  return (
    <Workspace section="printer">
      <PageHeader title="Manage connections" back={{ display: "mobile-icon", to: backToConsole }} />
      <Suspense fallback={<ConnectSkeleton />}>
        <ConnectContent address={params} />
      </Suspense>
    </Workspace>
  );
}
