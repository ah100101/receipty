import { requirePrototype } from "@/lib/prototype/route";
import { Welcome } from "@/components/printswarm/onboarding";
export const metadata = { title: "Meet your printer" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  return <Welcome {...await params} />;
}
