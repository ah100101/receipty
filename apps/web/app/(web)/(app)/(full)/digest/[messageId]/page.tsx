import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { DigestSkeleton } from "@/components/household/skeletons";
import { DigestContent } from "@/components/household/reply-screens";

export const metadata = {
  title: "Reply digest",
  description: "Read the reply digest from a printed Receipty receipt.",
};

export default function Page({ params }: PageProps<"/digest/[messageId]">) {
  return (
    <Workspace>
      <PageHeader title="Reply digest" />
      <Suspense fallback={<DigestSkeleton />}>
        <DigestContent address={params} />
      </Suspense>
    </Workspace>
  );
}
