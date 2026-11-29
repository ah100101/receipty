import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { serviceOrigin, virtualPrintersEnabled } from "@/lib/environment";
import { PrinterStation } from "./station";

// The flag is a runtime setting, so this page waits for a request before reading it.
export const instant = false;

export default async function DevelopmentPrinters() {
  const host = (await headers()).get("host");
  if (!virtualPrintersEnabled()) notFound();
  // A preview also answers on a per-deployment address. Passkeys and the station only work on the branch address.
  const origin = serviceOrigin();
  if (host !== new URL(origin).host) redirect(origin + "/dev/printers");
  return <PrinterStation />;
}
