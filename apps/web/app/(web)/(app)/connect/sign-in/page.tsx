import { Suspense } from "react";
import { PageHeader, Workspace } from "@/components/household/page-frame";
import { TextPlaceholder } from "@/components/household/placeholders";
import { ConnectSignInContent } from "@/components/household/screens";
import { signedOAuthQueryFrom } from "@/lib/print/mcp-connection";

export const metadata = { title: "Sign in to connect" };

type Route = PageProps<"/connect/sign-in">;

export default function Page({ searchParams }: Route) {
  return (
    <Workspace>
      <PageHeader title="Sign in to connect" />
      <Suspense
        fallback={
          <div className="content stack" inert>
            <p>
              <TextPlaceholder width="100%" />
              <TextPlaceholder width="40%" />
            </p>
          </div>
        }
      >
        <ConnectSignIn searchParams={searchParams} />
      </Suspense>
    </Workspace>
  );
}

async function ConnectSignIn({ searchParams }: Pick<Route, "searchParams">) {
  return <ConnectSignInContent signedOAuthQuery={signedOAuthQueryFrom(await searchParams)} />;
}
