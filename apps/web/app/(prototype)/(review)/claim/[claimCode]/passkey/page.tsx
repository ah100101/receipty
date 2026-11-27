import { requirePrototype } from "@/lib/prototype/route";
import { Claim } from "@/components/printswarm/onboarding";
export const metadata = { title: "Set up a passkey" };
export default async function Page({ params }: { params: Promise<{ claimCode: string }> }) {
  await requirePrototype();
  return <Claim {...await params} passkey />;
}
