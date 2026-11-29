import { requirePrototype } from "@/lib/prototype/route";
import { ApprovalPage } from "@/components/printswarm/approval";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Print approval" };
export default async function Page({
  params,
}: {
  params: Promise<{ printerId: string; approvalId: string }>;
}) {
  await requirePrototype();
  return <ApprovalPage {...await params} />;
}
