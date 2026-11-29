import { notFound } from "next/navigation";
import { virtualPrintersEnabled } from "@/lib/environment";
import { PrinterStation } from "./station";

export const dynamic = "force-dynamic";
export default function DevelopmentPrinters() {
  if (!virtualPrintersEnabled()) notFound();
  return <PrinterStation />;
}
