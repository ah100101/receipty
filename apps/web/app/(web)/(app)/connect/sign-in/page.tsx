import { PageHeader, Workspace } from "@/components/household/page-frame";
import { ConnectSignInContent } from "@/components/household/screens";

export const metadata = { title: "Sign in to connect" };

export default function Page() {
  return (
    <Workspace>
      <PageHeader title="Sign in to connect" />
      <ConnectSignInContent />
    </Workspace>
  );
}
