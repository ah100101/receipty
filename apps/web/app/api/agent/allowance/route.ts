import { z } from "zod";
import { readAgentServiceRequest } from "@/lib/agent/http";
import { readAiAllowance } from "@/lib/agent/usage";
import { noStore } from "@/lib/print/http";

const allowanceRequestSchema = z.object({ ownershipPeriodId: z.uuid() });

/** What a printer has spent this month. The agent asks before each model call and stops when it is exhausted. */
export async function POST(request: Request) {
  const allowanceRequest = await readAgentServiceRequest(request, allowanceRequestSchema);
  if (allowanceRequest instanceof Response) return allowanceRequest;
  return Response.json(await readAiAllowance(allowanceRequest.ownershipPeriodId), { headers: noStore });
}
