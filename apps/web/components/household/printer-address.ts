import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { householdSession, signInUrl } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";

export type PrinterAddress = Promise<{ printerId: string }>;

/**
 * The printer ID in the address, for a signed-in person. The sign-in page when signed out, not found when the
 * address holds no printer ID. Each read checks that the person is at the printer.
 */
export const signedInPrinterAddress = cache(async (address: PrinterAddress, section = "") => {
  const { printerId: id } = await address;
  const session = await householdSession();
  if (!session) redirect(signInUrl(isUuid(id) ? `/printers/${id}${section}` : null));
  if (!isUuid(id)) notFound();
  return { id, session };
});
