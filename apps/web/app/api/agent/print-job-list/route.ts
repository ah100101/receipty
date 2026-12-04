import { z } from "zod";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { listPrinterPrintJobs } from "@/lib/print/delivery";
import { noStore } from "@/lib/print/http";
import { printJobStateSchema, serializeJobSummary } from "@/lib/print/mcp";

const listJobsRequestSchema = actingMemberSchema.extend({
  limit: z.number().int().min(1).max(50).optional(),
  state: printJobStateSchema.optional(),
});

/** Lists recent visible print jobs on the person's printer, on behalf of the built-in agent. */
export async function POST(request: Request) {
  const req = await readAgentServiceRequest(request, listJobsRequestSchema);
  if (req instanceof Response) return req;
  const jobs = await listPrinterPrintJobs(
    { userId: req.userId, ownershipPeriodId: req.ownershipPeriodId, printerGrantId: null },
    { limit: req.limit, state: req.state },
  );
  if (!jobs) return notAMember();
  return Response.json({ jobs: jobs.map(serializeJobSummary) }, { headers: noStore });
}
