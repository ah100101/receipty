import { z } from "zod";
import { actingMemberSchema, notAMember, readAgentServiceRequest } from "@/lib/agent/http";
import { printDocumentSchema } from "@receipty/shared/print-document";
import { noStore, problem, renderProblem } from "@/lib/print/http";
import { serializeJobView } from "@/lib/print/mcp";
import { submitPrintJobAsMember, type SubmitPrintJobResult } from "@/lib/print/submit";

const printRequestSchema = actingMemberSchema.extend({
  document: printDocumentSchema,
  idempotencyKey: z.string().regex(/^[\x21-\x7e]{1,255}$/),
});

/** Prints a document for a person on their own printer, on behalf of the built-in agent. */
export async function POST(request: Request) {
  const printRequest = await readAgentServiceRequest(request, printRequestSchema);
  if (printRequest instanceof Response) return printRequest;
  const { userId, ownershipPeriodId, document, idempotencyKey } = printRequest;
  let result: SubmitPrintJobResult | null;
  try {
    result = await submitPrintJobAsMember({ userId }, ownershipPeriodId, { document, idempotencyKey });
  } catch (error) {
    return renderProblem(error);
  }
  if (!result) return notAMember();
  if (result.outcome === "idempotency_key_reused")
    return problem(409, "Conflict", { detail: "This idempotency key was already used with a different document." });
  return Response.json(serializeJobView(result.printJob), {
    status: result.outcome === "created" ? 201 : 200,
    headers: noStore,
  });
}
