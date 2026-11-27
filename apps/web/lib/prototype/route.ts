import "server-only";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { prototypeEnabled } from "@/lib/printer-environment";

// Next renders layouts and pages in parallel. Gate both before serializing fixture content.
export async function requirePrototype() {
  await connection();
  if (!prototypeEnabled()) notFound();
}
