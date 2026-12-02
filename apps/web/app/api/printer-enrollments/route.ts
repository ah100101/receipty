import { hasPrinterEnrollmentKey, registerBoard } from "@/lib/printer-enrollment";

/** Registers a new board for `pnpm flash-printer` and returns its one-time grant. */
export async function POST(request: Request) {
  const allowed = hasPrinterEnrollmentKey(request);
  if (allowed === null)
    return Response.json({ error: "Printer enrollment is not set up on this deployment. Run pnpm flash-printer." }, { status: 503 });
  if (!allowed) return Response.json({ error: "The printer enrollment key is wrong or was replaced. Run pnpm flash-printer again." }, { status: 401 });
  return Response.json(await registerBoard(), { headers: { "cache-control": "no-store" } });
}
