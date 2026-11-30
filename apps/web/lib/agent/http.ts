import { z } from "zod";
import { prototypeEnabled } from "@/lib/environment";
import { problem } from "@/lib/print/http";
import { fromAgentService } from "./credentials";

// The internal routes under /api/agent. Only the agent service calls them. It has already
// checked who the person is, so each request names the person and printer it acts for, and
// the data functions behind the routes check that person's membership again.

/** The person and printer a request from the agent acts for. */
export const actingMemberSchema = z.object({
  userId: z.string().min(1).max(200),
  ownershipPeriodId: z.uuid(),
});

/** The validated body of a request from the agent service, or the response to send back. */
export async function readAgentServiceRequest<Schema extends z.ZodType>(
  request: Request,
  schema: Schema,
): Promise<z.infer<Schema> | Response> {
  if (prototypeEnabled()) return new Response(null, { status: 404 });
  if (!fromAgentService(request))
    return problem(401, "Unauthorized", { detail: "Only the agent service may call this route." });
  let json: unknown;
  try {
    json = await request.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return problem(400, "Bad Request", { detail: "The request body is not valid JSON." });
  }
  const parsed = schema.safeParse(json);
  if (parsed.success) return parsed.data;
  return problem(422, "Unprocessable Content", {
    detail: "The request is not valid.",
    errors: parsed.error.issues.map((issue) => ({
      pointer: issue.path.map((segment) => "/" + String(segment)).join(""),
      detail: issue.message,
    })),
  });
}

/** The 403 for a person who is not a member of the printer the agent named. */
export function notAMember(): Response {
  return problem(403, "Forbidden", { detail: "This person is not a member of that printer." });
}
