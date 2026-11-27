import { requirePrototype } from "@/lib/prototype/route";
import { AgentConnections } from "@/components/printswarm/service";
export const metadata = { title: "Manage connections" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  return <AgentConnections {...await params} />;
}
