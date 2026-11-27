import { requirePrototype } from "@/lib/prototype/route";
import { Digest } from "@/components/printswarm/paper";
export const metadata = { title: "Reply digest" };
export default async function Page({ params }: { params: Promise<{ digestCode: string }> }) {
  await requirePrototype();
  return <Digest {...await params} />;
}
