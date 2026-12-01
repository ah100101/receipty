import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { serviceOrigin, virtualPrintersEnabled } from "@/lib/environment";
import { PrinterStation } from "./station";

// This page answers a real 404 when virtual printers are off and redirects a per-deployment address
// to the branch address. Both only work before streaming starts, so the page is allowed to block.
// See: https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/instant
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
