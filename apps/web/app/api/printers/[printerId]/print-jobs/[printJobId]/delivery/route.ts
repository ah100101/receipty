import { householdSession } from "@/lib/household/session";
import { isUuid } from "@/lib/household/store";
import { readDeliveryAsMember } from "@/lib/print/delivery";
import { noStore, problem } from "@/lib/print/http";

/**
 * Where a slip the agent printed has got to, for the chat that polls it. A Route Handler rather than a
 * Server Action, because the browser runs Server Actions one at a time and polling would hold up the rest.
 */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/printers/[printerId]/print-jobs/[printJobId]/delivery">,
) {
  const { printerId, printJobId } = await params;
  const session = await householdSession();
  if (!session) return problem(401, "Unauthorized", { detail: "Sign in to follow this receipt." });
  const delivery =
    isUuid(printerId) && isUuid(printJobId)
      ? await readDeliveryAsMember({ userId: session.user.id }, printerId, printJobId)
      : null;
  if (!delivery) return problem(404, "Not Found", { detail: "None of your printers has this receipt." });
  return Response.json(delivery, { headers: noStore });
}
