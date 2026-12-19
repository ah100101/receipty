import { revalidateTag } from "next/cache";
import { connection } from "next/server";
import { printerTag } from "@/lib/cache-tags";
import { validProof } from "@/lib/device-auth";
import {
  authorizePrinterEnrollmentOperator,
  chipIdPattern,
  enrollBoardDirectly,
  operatorAuthErrorResponse,
  printerEnrollmentProofOperation,
} from "@/lib/printer-enrollment";
import { isUuid } from "@/lib/uuid";

const noStoreHeaders = { "cache-control": "no-store" };

/** Confirms that `pnpm flash-printer` is authorized via Vercel OIDC before erasing the board's flash. */
export async function GET(request: Request) {
  await connection();
  const authStatus = await authorizePrinterEnrollmentOperator(request);
  if (authStatus !== "verified") return operatorAuthErrorResponse(authStatus);
  return new Response(null, { status: 204, headers: noStoreHeaders });
}

/** Permanently registers a board whose P-256 signing key was provisioned during `pnpm flash-printer`. */
export async function POST(request: Request) {
  const authStatus = await authorizePrinterEnrollmentOperator(request);
  if (authStatus !== "verified") return operatorAuthErrorResponse(authStatus);

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Send a JSON enrollment payload from pnpm flash-printer." }, { status: 400, headers: noStoreHeaders });
  }
  const { deviceId, chipId, publicKey, signature } = body as Record<string, unknown>;
  if (
    !isUuid(deviceId) ||
    typeof chipId !== "string" ||
    !chipIdPattern.test(chipId) ||
    typeof publicKey !== "string" ||
    typeof signature !== "string" ||
    !validProof(publicKey, signature, printerEnrollmentProofOperation, deviceId, chipId)
  ) {
    return Response.json(
      { error: "Invalid board enrollment payload or key proof. Update the repository and run pnpm flash-printer again." },
      { status: 400, headers: noStoreHeaders },
    );
  }

  const result = await enrollBoardDirectly({ deviceId, chipId, publicKey });
  if (result.status === "conflict") {
    return Response.json(
      { error: "This device ID or public key is already registered differently. Run pnpm flash-printer again." },
      { status: 409, headers: noStoreHeaders },
    );
  }
  for (const periodId of result.closedPeriodIds) {
    revalidateTag(printerTag(periodId), { expire: 0 });
  }
  return Response.json({ deviceId: result.deviceId, enrolled: true }, { headers: noStoreHeaders });
}
