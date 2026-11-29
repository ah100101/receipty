import { notFound } from "next/navigation";
import { connection } from "next/server";
import { virtualPrintersEnabled } from "@/lib/environment";
import { PrinterStation } from "./station";

// The flag is a runtime setting, so this page waits for a request before reading it.
export const instant = false;

export default async function DevelopmentPrinters() {
  await connection();
  if (!virtualPrintersEnabled()) notFound();
  return <PrinterStation />;
}
