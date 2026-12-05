import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { readPrinterQueueStatus, serializePrinterStatus } from "@/lib/print/delivery";
import { noStore } from "@/lib/print/http";
import { memberPrintCaller } from "@/lib/print/jobs";

/** Checks online/offline/quiet-hours status and pending queue count for the built-in agent. */
export async function POST(request: Request) {
  const req = await readAgentServiceRequest(request, actingMemberSchema);
  if (req instanceof Response) return req;
  const status = await readPrinterQueueStatus(memberPrintCaller(req));
  if (!status) return notAMember();
  return Response.json(serializePrinterStatus(status.status, status.pendingJobCount), { headers: noStore });
}
