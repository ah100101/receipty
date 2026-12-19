import { connection } from "next/server";
import { serviceOrigin } from "@/lib/environment";
import {
  authorizeOperator,
  listOperatorPrinters,
  operatorAuthErrorResponse,
} from "@/lib/printer-enrollment";

const noStoreHeaders = { "cache-control": "no-store" };

/** Lists enrolled printer boards for `pnpm printers`. */
export async function GET(request: Request) {
  await connection();
  const authStatus = await authorizeOperator(request);
  if (authStatus !== "verified") return operatorAuthErrorResponse(authStatus);
  const url = new URL(request.url);
  const includeRevoked = url.searchParams.get("all") === "1" || url.searchParams.get("all") === "true";
  const printers = await listOperatorPrinters({ includeRevoked });
  return Response.json(
    {
      environment: process.env.VERCEL_ENV ?? "development",
      origin: serviceOrigin(),
      printers,
    },
    { headers: noStoreHeaders },
  );
}
