import { Suspense } from "react";
import { deferredBack } from "@/components/household/back-link";
import { EarlierChatContent, earlierChatPlace } from "@/components/household/earlier-chat-screen";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { EarlierChatSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Earlier chat" };

export default function Page({ params }: PageProps<"/printers/[printerId]/chats/[chatId]">) {
  return (
    <Workspace section="printer">
      <PageHeader title="Earlier chat" back={deferredBack("label", async () => (await earlierChatPlace(params)).back)} />
      <Suspense fallback={<EarlierChatSkeleton />}>
        <EarlierChatContent address={params} />
      </Suspense>
    </Workspace>
  );
}
