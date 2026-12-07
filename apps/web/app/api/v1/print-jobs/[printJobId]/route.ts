import { isUuid } from "@/lib/uuid";
import { authorizeRequest } from "@/lib/print/http";
import { noStore, problem } from "@/lib/http";
import { readPrintJob } from "@/lib/print/jobs";

/** The state of a job this token created. */
export async function GET(request: Request, { params }: RouteContext<"/api/v1/print-jobs/[printJobId]">) {
  const authority = await authorizeRequest(request);
  if (authority instanceof Response) return authority;
  const { printJobId } = await params;
  const printJob = isUuid(printJobId) ? await readPrintJob(authority, printJobId) : null;
  if (!printJob) return problem(404, "Not Found", { detail: "This token has no print job with that ID." });
  return Response.json(printJob, { headers: noStore });
}
