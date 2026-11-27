import { requirePrototype } from "@/lib/prototype/route";
import { MemberInvite } from "@/components/printswarm/onboarding";
export const metadata = { title: "Printer invitation" };
export default async function Page({
  params,
}: {
  params: Promise<{ printerId: string; memberInviteCode: string }>;
}) {
  await requirePrototype();
  return <MemberInvite {...await params} />;
}
