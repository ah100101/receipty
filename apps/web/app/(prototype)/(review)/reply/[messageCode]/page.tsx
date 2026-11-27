import { requirePrototype } from "@/lib/prototype/route";
import { Reply } from "@/components/printswarm/paper";
export const metadata = { title: "Paper reply" };
export default async function Page({ params }: { params: Promise<{ messageCode: string }> }) {
  await requirePrototype();
  return <Reply {...await params} />;
}
