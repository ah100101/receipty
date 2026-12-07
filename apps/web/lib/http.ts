export const noStore = { "Cache-Control": "no-store" };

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
