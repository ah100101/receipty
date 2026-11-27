import { requirePrototype } from "@/lib/prototype/route";
import { Workspace } from "@/components/printswarm/shell-parts";
import { Composer, ComposeRail } from "@/components/printswarm/composer";
import { FeedHeader, FeedHistory } from "@/components/printswarm/feed";
export const metadata = { title: "Group print feed" };
export default async function Page({
  params,
}: {
  params: Promise<{ groupId: string; personId: string }>;
}) {
  await requirePrototype();
  const destination = await params;
  return (
    <Workspace rail={<ComposeRail {...destination} />}>
      <FeedHeader {...destination} />
      <FeedHistory {...destination} />
      <Composer {...destination} />
    </Workspace>
  );
}
