import { authorizeRequest, noStore, problem } from "@/lib/print/http";
import { readPrintJob } from "@/lib/print/jobs";

const printJobIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The state of a job this token created. */
export async function GET(request: Request, { params }: RouteContext<"/api/v1/print-jobs/[printJobId]">) {
  const authority = await authorizeRequest(request);
  if (authority instanceof Response) return authority;
  const { printJobId } = await params;
  const printJob = printJobIdPattern.test(printJobId) ? await readPrintJob(authority, printJobId) : null;
  if (!printJob) return problem(404, "Not Found", { detail: "This token has no print job with that ID." });
  return Response.json(printJob, { headers: noStore });
}
