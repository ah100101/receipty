import { Suspense } from "react";
import { Workspace } from "@/components/household/page-frame";
import { PrinterChatSkeleton } from "@/components/household/skeletons";
import { AgentChatScreen } from "@/components/household/agent-chat-screen";

export const metadata = { title: "Private printer chat" };

export default function Page({ params }: PageProps<"/printers/[printerId]">) {
  return (
    <Workspace section="printer">
      <Suspense fallback={<PrinterChatSkeleton />}>
        <AgentChatScreen address={params} />
      </Suspense>
    </Workspace>
  );
}
