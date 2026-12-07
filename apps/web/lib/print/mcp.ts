import { createMcpHandler, isJsonContentType, McpServer, readRequestBody } from "@modelcontextprotocol/server";
import { z } from "zod";
import { idempotencyKeySchema, printDocumentSchema, printJobStateSchema } from "@receipty/shared/print-document";
import {
  listPrinterPrintJobs,
  readPrinterPrintJob,
  readPrinterQueueStatus,
  serializeJobDetail,
  serializeJobSummary,
  serializePrinterStatus,
} from "./delivery";
import { noStore } from "@/lib/http";
import { maximumPrintRequestBytes } from "./http";
import {
  alreadyDispatchedReason,
  cancelPrinterPrintJob,
  notCancelableReason,
  serializeJobView,
  type PrintCaller,
} from "./jobs";
import { assertPrintableMediaOwnedBy, encodePng, PrintDocumentRenderError, renderPrintDocument } from "./render";
import { submitPrintJob } from "./submit";

// The MCP face of the print service, over the same lib/print functions that REST and Eve call.
// The route verifies OAuth and resolves the printer grant before a request reaches this file.

const serverInstructions =
  "Receipty prints on one thermal receipt printer that its owner connected. " +
  "A receipt is 72 mm wide, black on white, and as long as its content. " +
  "Paper cannot be taken back, so preview a receipt first when its layout matters. " +
  "You can also check printer status, list or inspect print jobs created by this connection, and cancel a pending job before the printer downloads it.";

const deliveryStateSchema = z
  .enum(["printed", "waiting", "napping", "offline", "expired", "canceled"])
  .describe(
    "printed: accepted by the printer. waiting: printer is online and will collect it soon. " +
      "napping: held until quiet hours end. offline: printer has not checked in recently. expired or canceled: will not print.",
  );

const printJobOutputSchema = z.object({
  id: z.string().describe("The print job's ID. Pass it to get_print_job or cancel_print_job."),
  state: printJobStateSchema,
  createdAt: z.string(),
  expiresAt: z.string().describe("A job the printer has not collected by this time expires."),
  usbAcceptedAt: z.string().nullable(),
});

const printJobSummaryOutputSchema = printJobOutputSchema.extend({
  title: z.string().describe("The receipt's heading or first line of text."),
  delivery: deliveryStateSchema,
  quietEndsAt: z.string().nullable().describe("When quiet hours end, if delivery is napping."),
});

const printJobDetailOutputSchema = printJobSummaryOutputSchema.extend({
  document: z.record(z.string(), z.unknown()).describe("The receipt document stored for this job."),
});

const printerStatusOutputSchema = z.object({
  state: z
    .enum(["online", "offline", "napping"])
    .describe("online: checking in and ready to print. offline: has not checked in recently. napping: online but in quiet hours."),
  lastSeenAt: z.string().nullable().describe("When the printer last checked in, or null if never."),
  quietEndsAt: z.string().nullable().describe("When quiet hours end, if state is napping."),
  pendingJobCount: z.number().int().nonnegative().describe("How many unexpired pending receipts from this caller are waiting."),
});

function jsonResult<T extends Record<string, unknown>>(structuredContent: T) {
  return { content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }], structuredContent };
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

export function jsonRpcError(status: number, code: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", error: { code, message }, id: null }, { status, headers: noStore });
}

/**
 * Validates Content-Type, reads up to `maximumPrintRequestBytes`, parses JSON, and rejects
 * JSON-RPC batch arrays so one HTTP request cannot amplify Satori + Sharp rendering.
 */
export async function readSingleJsonRpcBody(request: Request): Promise<{ parsedBody: unknown } | Response> {
  if (!isJsonContentType(request.headers.get("content-type")))
    return jsonRpcError(415, -32000, "Unsupported Media Type: Content-Type must be application/json.");
  let read: Awaited<ReturnType<typeof readRequestBody>>;
  try {
    read = await readRequestBody(request, maximumPrintRequestBytes);
  } catch {
    return jsonRpcError(400, -32700, "Parse error: could not read request body.");
  }
  if (read.tooLarge) return jsonRpcError(413, -32000, `MCP requests are limited to ${maximumPrintRequestBytes} bytes.`);
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(read.text);
  } catch {
    return jsonRpcError(400, -32700, "Parse error: request body is not valid JSON.");
  }
  if (Array.isArray(parsedBody)) return jsonRpcError(400, -32600, "JSON-RPC batch requests are not supported.");
  return { parsedBody };
}

export function createPrintServer(caller: PrintCaller): McpServer {
  const server = new McpServer({ name: "receipty", version: "1.0.0" }, { instructions: serverInstructions });

  server.registerTool(
    "preview_document",
    {
      title: "Preview a receipt",
      description:
        "Renders a document exactly as the receipt printer would print it and returns its length and image. Nothing is printed or stored.",
      inputSchema: z.object({ document: printDocumentSchema }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ document }) => {
      try {
        await assertPrintableMediaOwnedBy({ userId: caller.userId }, document);
        const slip = await renderPrintDocument(document);
        const png = await encodePng(slip);
        // The print head has 8 dots per millimeter.
        const widthMm = slip.widthDots / 8;
        const lengthMm = Math.round(slip.heightDots / 8);
        return {
          content: [
            { type: "text" as const, text: `The receipt is ${widthMm} mm wide and ${lengthMm} mm long.` },
            { type: "image" as const, data: png.toString("base64"), mimeType: "image/png" },
          ],
        };
      } catch (error) {
        return renderFailure(error);
      }
    },
  );

  server.registerTool(
    "print_document",
    {
      title: "Print a receipt",
      description:
        "Prints a document on the connected receipt printer and returns the print job. The job is accepted at once. " +
        "The printer collects it the next time it checks in, usually within seconds, or when it is next switched on.",
      inputSchema: z.object({
        document: printDocumentSchema,
        idempotencyKey: idempotencyKeySchema.describe(
          "A unique ID for this print, such as a UUID. Send the same value when you retry the same print, and it returns the first job instead of printing twice.",
        ),
      }),
      outputSchema: printJobOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ document, idempotencyKey }) => {
      try {
        const result = await submitPrintJob(caller, { document, idempotencyKey });
        if (!result) return toolFailure("This connection no longer has access to this printer.");
        if (result.outcome === "idempotency_key_reused")
          return toolFailure("This idempotencyKey was already used with a different document. Use a new one for a new print.");
        return jsonResult(serializeJobView(result.printJob));
      } catch (error) {
        return renderFailure(error);
      }
    },
  );

  server.registerTool(
    "list_print_jobs",
    {
      title: "List print jobs",
      description:
        "Lists recent print jobs created by this connection, newest first, with each job's title, state, and delivery status.",
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("How many recent jobs to return, from 1 to 50. Defaults to 20."),
        state: printJobStateSchema
          .optional()
          .describe("Optional filter for a specific state: pending, sending, usb_accepted, expired, or canceled."),
      }),
      outputSchema: z.object({ jobs: z.array(printJobSummaryOutputSchema) }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ limit, state }) => {
      const jobs = await listPrinterPrintJobs(caller, { limit, state });
      if (!jobs) return toolFailure("This connection no longer has access to this printer.");
      return jsonResult({ jobs: jobs.map(serializeJobSummary) });
    },
  );

  server.registerTool(
    "get_print_job",
    {
      title: "Get a print job",
      description:
        "Returns the current state, delivery status, timestamps, and receipt document of a print job created by this connection.",
      inputSchema: z.object({ printJobId: z.uuid().describe("The print job's UUID.") }),
      outputSchema: printJobDetailOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ printJobId }) => {
      const result = await readPrinterPrintJob(caller, printJobId);
      if (result.outcome === "unauthorized") return toolFailure("This connection no longer has access to this printer.");
      if (result.outcome === "not_found") return toolFailure("This connection has no print job with that ID.");
      return jsonResult(serializeJobDetail(result.job));
    },
  );

  server.registerTool(
    "get_printer_status",
    {
      title: "Check printer status",
      description:
        "Checks whether the connected receipt printer is online, offline, or in quiet hours (napping), when it last checked in, and how many pending print jobs from this connection are waiting.",
      inputSchema: z.object({}),
      outputSchema: printerStatusOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const status = await readPrinterQueueStatus(caller);
      if (!status) return toolFailure("This connection no longer has access to this printer.");
      return jsonResult(serializePrinterStatus(status.status, status.pendingJobCount));
    },
  );

  server.registerTool(
    "cancel_print_job",
    {
      title: "Cancel a print job",
      description:
        "Cancels a pending print job created by this connection before the printer downloads it. Repeating cancellation of an already-canceled job returns that canceled job.",
      inputSchema: z.object({ printJobId: z.uuid().describe("The UUID of the pending print job to cancel.") }),
      outputSchema: printJobOutputSchema,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ printJobId }) => {
      const result = await cancelPrinterPrintJob(caller, printJobId);
      if (result.outcome === "unauthorized") return toolFailure("This connection no longer has access to this printer.");
      if (result.outcome === "not_found") return toolFailure("This connection has no print job with that ID.");
      if (result.outcome === "already_dispatched") return toolFailure(alreadyDispatchedReason);
      if (result.outcome === "not_cancelable") return toolFailure(notCancelableReason[result.printJob.state]);
      return jsonResult(serializeJobView(result.printJob));
    },
  );

  return server;
}

/**
 * Serves one MCP request for the printer in `authInfo.extra.printCaller`.
 * It answers the 2026-07-28 protocol and, statelessly, clients that still speak the 2025 one.
 */
export const printMcpHandler = createMcpHandler(
  ({ authInfo }) => {
    const caller = authInfo?.extra?.printCaller as PrintCaller | undefined;
    if (!caller) throw new Error("The MCP handler was called before the request's printer caller was resolved");
    return createPrintServer(caller);
  },
  { maxRequestBodySize: maximumPrintRequestBytes },
);
