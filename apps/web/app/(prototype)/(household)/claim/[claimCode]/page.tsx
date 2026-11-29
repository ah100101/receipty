import { connection } from "next/server";
import { prototypeEnabled } from "@/lib/printer-environment";
import { ClaimScreen } from "@/components/household/screens";
import { Claim } from "@/components/printswarm/onboarding";
export const metadata = { title: "Meet your printer" };
export default async function Page({ params }: { params: Promise<{ claimCode: string }> }) {
  await connection();
  if (!prototypeEnabled()) return <ClaimScreen id={(await params).claimCode} />;
  return <Claim {...await params} />;
}
