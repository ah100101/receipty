import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { printDocumentSchema } from "@receipty/shared/print-document";
import type { PrinterGrantAuthority } from "./grants";
import { readPrintJob, type PrintJobView } from "./jobs";
import { encodePng, PrintDocumentRenderError, renderPrintDocument } from "./render";
import { submitPrintJob } from "./submit";

// The MCP face of the print service: three tools over the same functions the REST API calls.
// The route verifies the access token and resolves the printer before a request reaches this file.

const serverInstructions =
  "Receipty prints on one thermal receipt printer that its owner connected. " +
  "A slip is 72 mm wide, black on white, and as long as its content. " +
  "Paper cannot be taken back, so preview a slip first when its layout matters.";

const printJobOutputSchema = z.object({
  id: z.string().describe("The print job's ID. Pass it to get_print_job."),
  state: z
    .enum(["pending", "sending", "usb_accepted", "expired", "canceled"])
    .describe(
      "pending: waiting for the printer. sending: the printer is downloading it. usb_accepted: the printer took " +
        "the bytes, and paper can still come out a moment later. expired: the printer never collected it. canceled: stopped.",
    ),
  createdAt: z.string(),
  expiresAt: z.string().describe("A job the printer has not collected by this time expires."),
  usbAcceptedAt: z.string().nullable(),
});

function printJobResult(printJob: PrintJobView) {
  const job = {
    id: printJob.id,
    state: printJob.state,
    createdAt: printJob.createdAt.toISOString(),
    expiresAt: printJob.expiresAt.toISOString(),
    usbAcceptedAt: printJob.usbAcceptedAt?.toISOString() ?? null,
  };
  return { content: [{ type: "text" as const, text: JSON.stringify(job) }], structuredContent: job };
}

/** A failure the agent can act on, such as a character the printer's font lacks. */
function toolFailure(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

/** Turns a document that cannot go on paper into a tool failure. Any other error is rethrown. */
function renderFailure(error: unknown) {
  if (!(error instanceof PrintDocumentRenderError)) throw error;
  return toolFailure(error.message);
}

function createPrintServer(authority: PrinterGrantAuthority): McpServer {
  const server = new McpServer({ name: "receipty", version: "1.0.0" }, { instructions: serverInstructions });

  server.registerTool(
    "preview_document",
    {
      title: "Preview a slip",
      description:
        "Renders a document exactly as the receipt printer would print it and returns the image. Nothing is printed or stored.",
      inputSchema: z.object({ document: printDocumentSchema }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ document }) => {
      try {
        const png = await encodePng(await renderPrintDocument(document));
        return { content: [{ type: "image" as const, data: png.toString("base64"), mimeType: "image/png" }] };
      } catch (error) {
        return renderFailure(error);
      }
    },
  );

  server.registerTool(
    "print_document",
    {
      title: "Print a slip",
      description:
        "Prints a document on the connected receipt printer and returns the print job. The job is accepted at once. " +
        "The printer collects it the next time it checks in, usually within seconds, or when it is next switched on.",
      inputSchema: z.object({
        document: printDocumentSchema,
        idempotencyKey: z
          .string()
          .regex(/^[\x21-\x7e]{1,255}$/)
          .describe(
            "A unique ID for this print, such as a UUID. Send the same value when you retry the same print, and it returns the first job instead of printing twice.",
          ),
      }),
      outputSchema: printJobOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ document, idempotencyKey }) => {
      try {
        const result = await submitPrintJob(authority, { document, idempotencyKey });
        if (result.outcome === "idempotency_key_reused")
          return toolFailure("This idempotencyKey was already used with a different document. Use a new one for a new print.");
        return printJobResult(result.printJob);
      } catch (error) {
        return renderFailure(error);
      }
    },
  );

  server.registerTool(
    "get_print_job",
    {
      title: "Check a print job",
      description: "Returns the current state of a print job that this connection created.",
      inputSchema: z.object({ printJobId: z.uuid() }),
      outputSchema: printJobOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ printJobId }) => {
      const printJob = await readPrintJob(authority, printJobId);
      return printJob ? printJobResult(printJob) : toolFailure("This connection has no print job with that ID.");
    },
  );

  return server;
}

/**
 * Serves one MCP request for the printer in `authInfo.extra.printerGrantAuthority`.
 * It answers the 2026-07-28 protocol and, statelessly, clients that still speak the 2025 one.
 */
export const printMcpHandler = createMcpHandler(({ authInfo }) => {
  const authority = authInfo?.extra?.printerGrantAuthority as PrinterGrantAuthority | undefined;
  if (!authority) throw new Error("The MCP handler was called before the request's printer grant was resolved");
  return createPrintServer(authority);
});
