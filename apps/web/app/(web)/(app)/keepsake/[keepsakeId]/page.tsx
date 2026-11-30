import { Suspense } from "react";
import { KeepsakeScreen } from "@/components/household/booth-screens";
import { ScreenLoading } from "@/components/household/screens";

export const metadata = { title: "Booth keepsake" };

type Route = PageProps<"/keepsake/[keepsakeId]">;

export default function Page({ params }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Content params={params} />
    </Suspense>
  );
}

async function Content({ params }: Pick<Route, "params">) {
  return <KeepsakeScreen keepsakeId={(await params).keepsakeId} />;
}
