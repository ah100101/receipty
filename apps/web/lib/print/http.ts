import { printDocumentSchema, type PrintDocument } from "@receipty/shared/print-document";
import { authorizeScriptToken, type PrinterGrantAuthority } from "./grants";
import { PrintDocumentRenderError } from "./render";

// Shared pieces of the REST print API: errors, the bearer token check and reading a document.

export const noStore = { "Cache-Control": "no-store" };

// Shared across REST and MCP: a text-only document at every limit is well under 128 KiB.
export const maximumPrintRequestBytes = 128 * 1024;

type ProblemExtras = {
  detail?: string;
  /** One entry per bad field. The pointer is a JSON Pointer into the request body. */
  errors?: { pointer: string; detail: string }[];
  headers?: Record<string, string>;
};

/** An error response in RFC 9457 problem details form. */
export function problem(status: number, title: string, { detail, errors, headers }: ProblemExtras = {}): Response {
  return Response.json(
    { type: "about:blank", title, status, detail, errors },
    { status, headers: { "Content-Type": "application/problem+json", ...noStore, ...headers } },
  );
}

/** The grant behind the request's bearer token, or the 401 to send back. */
export async function authorizeRequest(request: Request): Promise<PrinterGrantAuthority | Response> {
  const bearer = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
  const authority = bearer ? await authorizeScriptToken(bearer[1]) : null;
  return (
    authority ??
    problem(401, "Unauthorized", {
      detail: "Send a working script token in the Authorization header as a Bearer token.",
      headers: { "WWW-Authenticate": "Bearer" },
    })
  );
}

/** The validated document in the request body, or the 4xx to send back. */
export async function readPrintDocument(request: Request): Promise<PrintDocument | Response> {
  const body = await request.text();
  if (Buffer.byteLength(body, "utf8") > maximumPrintRequestBytes)
    return problem(413, "Content Too Large", {
      detail: `A print document is at most ${maximumPrintRequestBytes} bytes of JSON.`,
    });
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return problem(400, "Bad Request", { detail: "The request body is not valid JSON." });
  }
  const parsed = printDocumentSchema.safeParse(json);
  if (parsed.success) return parsed.data;
  return problem(422, "Unprocessable Content", {
    detail: "The body is not a valid version 1 print document.",
    errors: parsed.error.issues.map((issue) => ({
      pointer: issue.path.map((segment) => "/" + String(segment)).join(""),
      detail: issue.message,
    })),
  });
}

/** Turns a document that cannot go on paper into a 422. Any other error is rethrown. */
export function renderProblem(error: unknown): Response {
  if (!(error instanceof PrintDocumentRenderError)) throw error;
  return problem(422, "Unprocessable Content", { detail: error.message });
}
