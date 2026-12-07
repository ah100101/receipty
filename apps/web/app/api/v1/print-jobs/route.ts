import { idempotencyKeyPattern } from "@receipty/shared/print-document";
import { authorizeRequest, readPrintDocument, renderProblem } from "@/lib/print/http";
import { noStore, problem } from "@/lib/http";
import { submitPrintJob, type SubmitPrintJobResult } from "@/lib/print/submit";

/** Prints a document on the token's printer. Retry with the same Idempotency-Key to get the same job back. */
export async function POST(request: Request) {
  const authority = await authorizeRequest(request);
  if (authority instanceof Response) return authority;
  const idempotencyKey = request.headers.get("idempotency-key");
  if (!idempotencyKey || !idempotencyKeyPattern.test(idempotencyKey))
    return problem(400, "Bad Request", {
      detail:
        "Send an Idempotency-Key header of 1 to 255 visible ASCII characters, and reuse it when you retry this request.",
    });
  const document = await readPrintDocument(request);
  if (document instanceof Response) return document;
  let result: SubmitPrintJobResult | null;
  try {
    result = await submitPrintJob(authority, { document, idempotencyKey });
  } catch (error) {
    return renderProblem(error);
  }
  if (!result)
    return problem(401, "Unauthorized", {
      detail: "This script token is no longer active.",
      headers: { "WWW-Authenticate": "Bearer" },
    });
  if (result.outcome === "idempotency_key_reused")
    return problem(409, "Conflict", {
      detail: "This Idempotency-Key was already used with a different document.",
    });
  return Response.json(result.printJob, {
    status: result.outcome === "created" ? 201 : 200,
    headers: { ...noStore, Location: "/api/v1/print-jobs/" + result.printJob.id },
  });
}
