import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { DigestContent } from "@/components/household/reply-screens";

export const metadata = { title: "Reply digest" };

export default function Page({ params }: PageProps<"/digest/[messageId]">) {
  return (
    <Workspace>
      <PageHeader title="Reply digest" />
      <Suspense fallback={<ContentPlaceholder />}>
        <DigestContent address={params} />
      </Suspense>
    </Workspace>
  );
}
