import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { PrinterWelcomeContent } from "@/components/household/screens";

export const metadata = { title: "Make this printer yours" };

export default function Page({ params }: PageProps<"/printers/[printerId]/welcome">) {
  return (
    <Workspace>
      <PageHeader title="Make this printer yours" />
      <Suspense fallback={<ContentPlaceholder />}>
        <PrinterWelcomeContent address={params} />
      </Suspense>
    </Workspace>
  );
}
