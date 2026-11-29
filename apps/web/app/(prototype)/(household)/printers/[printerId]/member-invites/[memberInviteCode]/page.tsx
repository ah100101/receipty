import { connection } from "next/server";
import { prototypeEnabled } from "@/lib/printer-environment";
import { ClaimScreen } from "@/components/household/screens";
import { MemberInvite } from "@/components/printswarm/onboarding";
export const metadata = { title: "Printer invitation" };
export default async function Page({
  params,
}: {
  params: Promise<{ printerId: string; memberInviteCode: string }>;
}) {
  await connection();
  const invitation = await params;
  if (prototypeEnabled()) return <MemberInvite {...invitation} />;
  return <ClaimScreen id={invitation.memberInviteCode} invitedPrinterId={invitation.printerId} />;
}
