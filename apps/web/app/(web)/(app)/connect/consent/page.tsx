import { Suspense } from "react";
import { McpConnectionConsentScreen, ScreenLoading } from "@/components/household/screens";
import { signedOAuthQueryFrom } from "@/lib/print/mcp-connection";

export const metadata = { title: "Connect an agent" };

type Route = PageProps<"/connect/consent">;

export default function Page({ searchParams }: Route) {
  return (
    <Suspense fallback={<ScreenLoading />}>
      <Consent searchParams={searchParams} />
    </Suspense>
  );
}

async function Consent({ searchParams }: Pick<Route, "searchParams">) {
  return <McpConnectionConsentScreen signedOAuthQuery={signedOAuthQueryFrom(await searchParams)} />;
}
