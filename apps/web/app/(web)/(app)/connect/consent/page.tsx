import { Suspense } from "react";
import { Workspace } from "@/components/household/page-frame";
import { ConsentSkeleton } from "@/components/household/skeletons";
import { McpConnectionConsentScreen } from "@/components/household/screens";
import { signedOAuthQueryFrom } from "@/lib/print/mcp-connection";

export const metadata = { title: "Connect an agent" };

type Route = PageProps<"/connect/consent">;

export default function Page({ searchParams }: Route) {
  return (
    <Workspace>
      <Suspense fallback={<ConsentSkeleton />}>
        <Consent searchParams={searchParams} />
      </Suspense>
    </Workspace>
  );
}

async function Consent({ searchParams }: Pick<Route, "searchParams">) {
  return <McpConnectionConsentScreen signedOAuthQuery={signedOAuthQueryFrom(await searchParams)} />;
}
