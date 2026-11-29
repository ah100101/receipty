import { requirePrototype } from "@/lib/prototype/route";
import { Workspace } from "@/components/printswarm/shell-parts";
import { EveHeader, EveChat } from "@/components/printswarm/eve";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export const metadata = { title: "Private printer chat" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  const { printerId } = await params;
  return (
    <Workspace>
      <EveHeader printerId={printerId} />
      <EveChat printerId={printerId} />
    </Workspace>
  );
}
