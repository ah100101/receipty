import { z } from "zod";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { noStore, problem } from "@/lib/print/http";
import { cancelPrinterPrintJob } from "@/lib/print/jobs";
import { alreadyDispatchedReason, notCancelableReason, serializeJobView } from "@/lib/print/mcp";

const cancelJobRequestSchema = actingMemberSchema.extend({
  printJobId: z.uuid(),
});

/** Cancels one of the person's own pending, unleased, non-group print jobs, on behalf of the built-in agent. */
export async function POST(request: Request) {
  const req = await readAgentServiceRequest(request, cancelJobRequestSchema);
  if (req instanceof Response) return req;
  const result = await cancelPrinterPrintJob(
    { userId: req.userId, ownershipPeriodId: req.ownershipPeriodId, printerGrantId: null },
    req.printJobId,
  );
  if (result.outcome === "unauthorized") return notAMember();
  if (result.outcome === "not_found")
    return problem(404, "Not Found", {
      detail: "No cancelable print job with that ID was found among your slips on this printer.",
    });
  if (result.outcome === "already_dispatched") return problem(409, "Conflict", { detail: alreadyDispatchedReason });
  if (result.outcome === "not_cancelable")
    return problem(409, "Conflict", { detail: notCancelableReason[result.printJob.state] });
  return Response.json(serializeJobView(result.printJob), { headers: noStore });
}
