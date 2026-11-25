import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { deviceOrigin, printerScope } from "../../../lib/printer-environment";
import { PrinterStation } from "./station";

export const dynamic = "force-dynamic";
export default async function DevelopmentPrinters() {
  if (!printerScope()) notFound();
  if (process.env.VERCEL_ENV === "preview") {
    const origin = deviceOrigin();
    if ((await headers()).get("host") !== new URL(origin).host) redirect(origin + "/dev/printers");
  }
  return <PrinterStation />;
}
