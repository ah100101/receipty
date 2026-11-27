import { requirePrototype } from "@/lib/prototype/route";
import { Keepsake } from "@/components/printswarm/paper";
export const metadata = { title: "Booth keepsake" };
export default async function Page({ params }: { params: Promise<{ keepsakeCode: string }> }) {
  await requirePrototype();
  return <Keepsake {...await params} />;
}
