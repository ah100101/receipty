import { requirePrototype } from "@/lib/prototype/route";
import { Workspace } from "@/components/printswarm/shell-parts";
import { Composer } from "@/components/printswarm/composer";
import { FeedHeader, FeedHistory } from "@/components/printswarm/feed";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Group print feed" };
export default async function Page({
  params,
}: {
  params: Promise<{ groupId: string; personId: string }>;
}) {
  await requirePrototype();
  const destination = await params;
  return (
    <Workspace>
      <FeedHeader {...destination} />
      <FeedHistory {...destination} />
      <Composer {...destination} />
    </Workspace>
  );
}
