import { NextRequest, NextResponse } from "next/server";
import { serviceOrigin, virtualPrintersEnabled } from "@/lib/environment";
import { paperStates, queueFixture, runPrinterCycle, startPrinter, type VirtualPrinter } from "@/lib/virtual-printer/station";

export const maxDuration = 120;
const uuidPattern = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const fixtures = ["bands", "qr", "short", "expiring"] as const;
const faults = ["normal", "disconnect", "drop-request", "drop-response"] as const;
const empty = (status: number) => new Response(null, { status });

/** The printer the browser sent, when every field has the shape this station writes. */
function postedPrinter(value: unknown): VirtualPrinter | null {
  if (!value || typeof value !== "object") return null;
  const printer = value as Record<string, unknown>;
  if (typeof printer.deviceId !== "string" || !uuidPattern.test(printer.deviceId)) return null;
  if (typeof printer.privateKey !== "string" || printer.privateKey.length > 1000 || !printer.privateKey.startsWith("-----BEGIN PRIVATE KEY-----")) return null;
  if (printer.grant !== null && (typeof printer.grant !== "string" || !secretPattern.test(printer.grant))) return null;
  if (printer.sessionToken !== null && (typeof printer.sessionToken !== "string" || !secretPattern.test(printer.sessionToken))) return null;
  if (!paperStates.includes(printer.paperState as VirtualPrinter["paperState"])) return null;
  return {
    deviceId: printer.deviceId,
    privateKey: printer.privateKey,
    grant: printer.grant,
    sessionToken: printer.sessionToken,
    paperState: printer.paperState as VirtualPrinter["paperState"],
  };
}

export async function POST(request: NextRequest) {
  if (!virtualPrintersEnabled()) return empty(404);
  if (request.headers.get("origin") !== serviceOrigin() || !request.headers.get("content-type")?.startsWith("application/json")) return empty(403);
  let input;
  try {
    input = await request.json();
  } catch {
    return empty(400);
  }
  if (!input || typeof input !== "object") return empty(400);
  if (input.action === "start") return NextResponse.json({ printer: await startPrinter() });
  const printer = postedPrinter(input.printer);
  if (!printer) return empty(400);
  if (input.action === "print" && fixtures.includes(input.fixture)) {
    const status = await queueFixture(printer, input.fixture);
    return status ? NextResponse.json({ status }) : empty(404);
  }
  if (input.action === "claim" && typeof input.requestId === "string" && uuidPattern.test(input.requestId))
    return NextResponse.json(await runPrinterCycle(printer, "normal", { claimRequest: input.requestId }));
  if (input.action === "reset-ownership") return NextResponse.json(await runPrinterCycle(printer, "normal", { resetOwnership: true }));
  if (input.action === "tick" && faults.includes(input.fault)) return NextResponse.json(await runPrinterCycle(printer, input.fault));
  return empty(400);
}
