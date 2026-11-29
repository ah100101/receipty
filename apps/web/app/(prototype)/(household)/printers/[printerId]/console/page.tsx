import { connection } from "next/server";
import { prototypeEnabled } from "@/lib/printer-environment";
import { PrinterScreen } from "@/components/household/screens";
import { PrinterConsole } from "@/components/printswarm/service";
export const metadata = { title: "Printer console" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await connection();
  if (!prototypeEnabled()) return <PrinterScreen id={(await params).printerId} />;
  return <PrinterConsole {...await params} />;
}
