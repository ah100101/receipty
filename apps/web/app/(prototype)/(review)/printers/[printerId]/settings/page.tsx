import { requirePrototype } from "@/lib/prototype/route";
import { PrinterSettings } from "@/components/printswarm/settings";
export const metadata = { title: "Printer settings" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  return <PrinterSettings {...await params} />;
}
