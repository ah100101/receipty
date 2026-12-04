import { chipIdPattern, hasPrinterEnrollmentKey, registerBoard } from "@/lib/printer-enrollment";

/** Confirms that `pnpm flash-printer` is holding the deployment's active printer enrollment key. */
export async function GET(request: Request) {
  const allowed = hasPrinterEnrollmentKey(request);
  if (allowed === null) return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  if (!allowed) return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

/** Registers a new board for `pnpm flash-printer` and returns its one-time grant. */
export async function POST(request: Request) {
  const allowed = hasPrinterEnrollmentKey(request);
  if (allowed === null)
    return Response.json({ error: "Printer enrollment is not set up on this deployment. Run pnpm flash-printer." }, { status: 503 });
  if (!allowed) return Response.json({ error: "The printer enrollment key is wrong or was replaced. Run pnpm flash-printer again." }, { status: 401 });
  const body = await request.json().catch(() => null);
  const chipId = body && typeof body === "object" && !Array.isArray(body) ? body.chipId : undefined;
  if (typeof chipId !== "string" || !chipIdPattern.test(chipId))
    return Response.json({ error: "Send the board's chip ID. Update the repository and run pnpm flash-printer again." }, { status: 400 });
  return Response.json(await registerBoard(chipId), { headers: { "cache-control": "no-store" } });
}
