import { z } from "zod";
import { printDocumentSchema } from "@receipty/shared/print-document";

/** The JSON Schema of a version 1 print document, generated from the schema the service validates with. */
export function GET() {
  return Response.json(z.toJSONSchema(printDocumentSchema));
}
