import { connection } from "next/server";
import { prototypeEnabled } from "@/lib/printer-environment";
import { PrinterScreen } from "@/components/household/screens";
import { Welcome } from "@/components/printswarm/onboarding";
export const metadata = { title: "Meet your printer" };
export default async function Page({ params }: { params: Promise<{ printerId: string }> }) {
  await connection();
  if (!prototypeEnabled()) return <PrinterScreen id={(await params).printerId} welcome />;
  return <Welcome {...await params} />;
}
