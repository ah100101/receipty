import { Suspense } from "react";
import { DigestScreen } from "@/components/household/reply-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Reply digest" };

type Route = PageProps<"/digest/[messageId]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <DigestScreen messageId={(await params).messageId} />;
}
