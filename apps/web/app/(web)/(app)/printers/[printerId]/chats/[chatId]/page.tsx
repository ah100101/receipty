import { Suspense } from "react";
import { EarlierChatContent, earlierChatPlace } from "@/components/household/earlier-chat-screen";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { EarlierChatSkeleton } from "@/components/household/skeletons";

export const metadata = { title: "Earlier chat" };

export default function Page({ params }: PageProps<"/printers/[printerId]/chats/[chatId]">) {
  const place = earlierChatPlace(params);
  return (
    <Workspace section="printer">
      <PageHeader title="Earlier chat" back={{ display: "label", to: place.then((found) => found.back) }} />
      <Suspense fallback={<EarlierChatSkeleton />}>
        <EarlierChatContent place={place} />
      </Suspense>
    </Workspace>
  );
}
