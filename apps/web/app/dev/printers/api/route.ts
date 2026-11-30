import { NextRequest, NextResponse } from "next/server";
import { serviceOrigin, virtualPrintersEnabled } from "@/lib/environment";
import { randomSecret, secretHash } from "@/lib/secrets";
import { startPrinter, changePaperState, listPrinters, queueFixture, receiptImage, tickPrinter } from "@/lib/virtual-printer/station";

export const maxDuration = 120;
const cookieName = "printswarm_printer_operator";
const empty = (status: number) => new Response(null, { status });
function ownerCookie(req: NextRequest) {
  const cookie = req.cookies.get(cookieName)?.value;
  return cookie && /^[\w-]{43}$/.test(cookie) ? cookie : null;
}
export async function GET(req: NextRequest) {
  if (!virtualPrintersEnabled()) return empty(404);
  const cookie = ownerCookie(req);
  const attempt = req.nextUrl.searchParams.get("receipt");
  if (attempt !== null) {
    if (!cookie || !/^\d{1,18}$/.test(attempt)) return empty(404);
    try {
      const paper = await receiptImage(secretHash(cookie), attempt);
      return paper ? new Response(new Uint8Array(paper.png), { headers: {
        "content-type": "image/png", "cache-control": "private, no-store", "x-paper-cuts": paper.cuts.join(",")
      } }) : empty(404);
    } catch (error) {
      if (error instanceof Error && /^(Unsupported ESC\/POS|Incomplete raster|Invalid raster|Receipt preview exceeds)/.test(error.message))
        return NextResponse.json({ error: error.message }, { status: 422 });
      throw error;
    }
  }
  return NextResponse.json(cookie ? await listPrinters(secretHash(cookie)) : { printers: [], receipts: [] },
    { headers: { "cache-control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  if (!virtualPrintersEnabled()) return empty(404);
  if (req.headers.get("origin") !== serviceOrigin() || !req.headers.get("content-type")?.startsWith("application/json")) return empty(403);
  let input;
  try { input = await req.json(); } catch { return empty(400); }
  if (!input || typeof input !== "object") return empty(400);
  const existingCookie = ownerCookie(req);
  if (input.action === "start") {
    const cookie = existingCookie || randomSecret();
    const response = NextResponse.json({ id: await startPrinter(secretHash(cookie)) });
    if (!existingCookie) response.cookies.set(cookieName, cookie, { httpOnly: true, secure: serviceOrigin().startsWith("https:"),
      sameSite: "strict", path: "/dev/printers", maxAge: 60 * 60 * 24 * 7 });
    return response;
  }
  if (!existingCookie) return empty(403);
  if (typeof input.id !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.id)) return empty(400);
  const owner = secretHash(existingCookie);
  if (input.action === "paper" && ["ready", "empty", "open", "disconnected"].includes(input.state)) {
    const changed = await changePaperState(owner, input.id, input.state);
    return changed ? NextResponse.json({ status: "Printer updated" }) : empty(409);
  }
  if (input.action === "print" && ["bands", "qr", "short", "expiring"].includes(input.fixture)) {
    const status = await queueFixture(owner, input.id, input.fixture);
    return status ? NextResponse.json({ status }) : empty(404);
  }
  if (input.action === "claim" && typeof input.requestId === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.requestId)) {
    const status = await whenPrinterIsFree(() => tickPrinter(owner, input.id, "normal", { claimRequest: input.requestId }));
    return NextResponse.json({ status });
  }
  if (input.action === "reset-ownership")
    return NextResponse.json({ status: await whenPrinterIsFree(() => tickPrinter(owner, input.id, "normal", { resetOwnership: true })) });
  if (input.action === "tick" && ["normal", "disconnect", "drop-request", "drop-response"].includes(input.fault))
    return NextResponse.json({ status: await tickPrinter(owner, input.id, input.fault) });
  return empty(400);
}

/**
 * A button press can land while the station's own poll holds the printer, which answers
 * "Unavailable". Try again for up to ten seconds, as a person would press the button again.
 */
async function whenPrinterIsFree(cycle: () => Promise<string>): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    const status = await cycle();
    if (status !== "Unavailable" || attempt === 10) return status;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

