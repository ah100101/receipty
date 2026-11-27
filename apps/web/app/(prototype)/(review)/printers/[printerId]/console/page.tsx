import { requirePrototype } from "@/lib/prototype/route";
import { PrinterConsole } from "@/components/printswarm/service";
export const metadata = { title: "Printer console" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await requirePrototype();
  return <PrinterConsole {...await params} />;
}
