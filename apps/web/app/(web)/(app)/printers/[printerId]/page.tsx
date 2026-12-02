import { Suspense } from "react";
import { AgentChatScreen, ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Private printer chat" };

type Route = PageProps<"/printers/[printerId]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Chat params={params} />
    </Suspense>
  );
}

async function Chat({ params }: Pick<Route, "params">) {
  return <AgentChatScreen id={(await params).printerId} />;
}
