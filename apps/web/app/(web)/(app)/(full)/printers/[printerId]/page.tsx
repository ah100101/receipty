import { Suspense } from "react";
import { Workspace } from "@/components/household/page-frame";
import { PrinterChatBodySkeleton, PrinterChatSkeleton } from "@/components/household/skeletons";
import { AgentChatBody, AgentChatShell } from "@/components/household/agent-chat-screen";

export const metadata = { title: "Private printer chat" };

export default function Page({ params }: PageProps<"/printers/[printerId]">) {
  return (
    <Workspace section="printer">
      <Suspense fallback={<PrinterChatSkeleton />}>
        <AgentChatShell address={params}>
          <Suspense fallback={<PrinterChatBodySkeleton />}>
            <AgentChatBody address={params} />
          </Suspense>
        </AgentChatShell>
      </Suspense>
    </Workspace>
  );
}
