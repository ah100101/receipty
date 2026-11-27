import { requirePrototype } from "@/lib/prototype/route";
import { ApprovalPage } from "@/components/printswarm/approval";
export const metadata = { title: "Print approval" };
export default async function Page({
  params,
}: {
  params: Promise<{ printerId: string; approvalId: string }>;
}) {
  await requirePrototype();
  return <ApprovalPage {...await params} />;
}
