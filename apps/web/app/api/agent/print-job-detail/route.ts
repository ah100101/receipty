import { z } from "zod";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { readPrinterPrintJob } from "@/lib/print/delivery";
import { noStore, problem } from "@/lib/print/http";
import { serializeJobDetail } from "@/lib/print/mcp";

const readJobRequestSchema = actingMemberSchema.extend({
  printJobId: z.uuid(),
});

/** Reads one visible print job and its sanitized document for the built-in agent. */
export async function POST(request: Request) {
  const req = await readAgentServiceRequest(request, readJobRequestSchema);
  if (req instanceof Response) return req;
  const result = await readPrinterPrintJob(
    { userId: req.userId, ownershipPeriodId: req.ownershipPeriodId, printerGrantId: null },
    req.printJobId,
  );
  if (result.outcome === "unauthorized") return notAMember();
  if (result.outcome === "not_found")
    return problem(404, "Not Found", { detail: "This printer has no visible print job with that ID." });
  return Response.json(serializeJobDetail(result.job), { headers: noStore });
}
