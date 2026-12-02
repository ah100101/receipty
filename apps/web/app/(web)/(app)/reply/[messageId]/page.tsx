import { Suspense } from "react";
import { ContentPlaceholder, PageHeader, Workspace } from "@/components/household/page-frame";
import { ReplyContent } from "@/components/household/reply-screens";

export const metadata = { title: "Reply" };

export default function Page({ params }: PageProps<"/reply/[messageId]">) {
  return (
    <Workspace>
      <PageHeader title="Reply" />
      <Suspense fallback={<ContentPlaceholder />}>
        <ReplyContent address={params} />
      </Suspense>
    </Workspace>
  );
}
