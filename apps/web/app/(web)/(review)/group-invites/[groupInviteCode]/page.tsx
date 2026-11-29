import { requirePrototype } from "@/lib/prototype/route";
import { GroupInvite } from "@/components/printswarm/onboarding";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Group invitation" };
export default async function Page({ params }: { params: Promise<{ groupInviteCode: string }> }) {
  await requirePrototype();
  return <GroupInvite {...await params} />;
}
