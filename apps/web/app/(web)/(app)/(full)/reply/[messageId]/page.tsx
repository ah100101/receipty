import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { ReplySkeleton } from "@/components/household/skeletons";
import { ReplyContent } from "@/components/household/reply-screens";

export const metadata = {
  title: "Reply",
  description: "Send a reply from a printed Receipty receipt.",
};

export default function Page({ params }: PageProps<"/reply/[messageId]">) {
  return (
    <Workspace>
      <PageHeader title="Reply" />
      <Suspense fallback={<ReplySkeleton />}>
        <ReplyContent address={params} />
      </Suspense>
    </Workspace>
  );
}
