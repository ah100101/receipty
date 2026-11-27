import { requirePrototype } from "@/lib/prototype/route";
import { GroupInvite } from "@/components/printswarm/onboarding";
export const metadata = { title: "Group invitation" };
export default async function Page({ params }: { params: Promise<{ groupInviteCode: string }> }) {
  await requirePrototype();
  return <GroupInvite {...await params} />;
}
