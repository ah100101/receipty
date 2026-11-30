import { Suspense } from "react";
import { ReplyScreen } from "@/components/household/reply-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Paper reply" };

type Route = PageProps<"/reply/[messageId]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <ReplyScreen messageId={(await params).messageId} />;
}
