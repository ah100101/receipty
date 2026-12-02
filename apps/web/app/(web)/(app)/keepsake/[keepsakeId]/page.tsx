import { Suspense } from "react";
import { KeepsakeContent } from "@/components/household/booth-screens";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";

export const metadata = { title: "Booth keepsake" };

export default function Page({ params }: PageProps<"/keepsake/[keepsakeId]">) {
  return (
    <Workspace>
      <PageHeader title="Booth keepsake" />
      <Suspense fallback={<ContentPlaceholder />}>
        <KeepsakeContent address={params} />
      </Suspense>
    </Workspace>
  );
}
