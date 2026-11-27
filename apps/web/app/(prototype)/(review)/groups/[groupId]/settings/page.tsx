import { requirePrototype } from "@/lib/prototype/route";
import { GroupSettings } from "@/components/printswarm/group-settings";
export const metadata = { title: "Group settings" };
export default async function Page({ params }: { params: Promise<{ groupId: string }> }) {
  await requirePrototype();
  return <GroupSettings {...await params} />;
}
