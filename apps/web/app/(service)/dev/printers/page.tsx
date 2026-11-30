import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { serviceOrigin, virtualPrintersEnabled } from "@/lib/environment";
import { PrinterStation } from "./station";

// The flag is a runtime setting, so this page waits for a request before reading it.
export const instant = false;

export default async function DevelopmentPrinters() {
  // Behind a proxy, such as vercel dev locally, Host is the proxy's own address and the
  // forwarded host is the one the visitor used.
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (!virtualPrintersEnabled()) notFound();
  // A preview also answers on a per-deployment address. Passkeys and the station only work on the branch address.
  const origin = serviceOrigin();
  if (host !== new URL(origin).host) redirect(origin + "/dev/printers");
  return <PrinterStation />;
}
