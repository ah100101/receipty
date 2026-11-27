import { requirePrototype } from "@/lib/prototype/route";
import { Workspace } from "@/components/printswarm/shell-parts";
import { EveHeader, EveChat, EveRail } from "@/components/printswarm/eve";
export const metadata = { title: "Private printer chat" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  const { printerId } = await params;
  return (
    <Workspace rail={<EveRail printerId={printerId} />}>
      <EveHeader printerId={printerId} />
      <EveChat printerId={printerId} />
    </Workspace>
  );
}
