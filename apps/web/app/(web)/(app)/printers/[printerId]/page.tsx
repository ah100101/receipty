import { Suspense } from "react";
import { PagePlaceholder, Workspace } from "@/components/household/page-frame";
import { AgentChatScreen } from "@/components/household/screens";

export const metadata = { title: "Private printer chat" };

export default function Page({ params }: PageProps<"/printers/[printerId]">) {
  return (
    <Workspace>
      <Suspense fallback={<PagePlaceholder />}>
        <AgentChatScreen address={params} />
      </Suspense>
    </Workspace>
  );
}
