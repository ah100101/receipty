import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { readPrinterQueueStatus } from "@/lib/print/delivery";
import { noStore } from "@/lib/print/http";
import { serializePrinterStatus } from "@/lib/print/mcp";

/** Checks online/offline/quiet-hours status and pending queue count for the built-in agent. */
export async function POST(request: Request) {
  const req = await readAgentServiceRequest(request, actingMemberSchema);
  if (req instanceof Response) return req;
  const status = await readPrinterQueueStatus({
    userId: req.userId,
    ownershipPeriodId: req.ownershipPeriodId,
    printerGrantId: null,
  });
  if (!status) return notAMember();
  return Response.json(serializePrinterStatus(status.status, status.pendingJobCount), { headers: noStore });
}
