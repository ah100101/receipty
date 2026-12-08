import { createHash } from "node:crypto";
import { extractBearerToken, verifyJwtHmac } from "eve/channels/auth";
import { fileMemory, inMemory, type MemoryDocumentBackend } from "eve/memory/file";
import { vercelBlob } from "eve/memory/file/vercel";
import {
  agentAccessTokenAudience,
  agentAccessTokenSecret,
  agentServiceSecret,
} from "@receipty/shared/agent-credentials";
import { blobScope, ownDeploymentHeaders, serviceOrigin } from "@receipty/shared/deployment";
import { z } from "zod";

// How the agent reaches the Receipty app, which signs people in and owns the print service.

const accessTokenClaimsSchema = z.object({
  sub: z.string().min(1),
  printer: z.uuid(),
  printer_name: z.string().min(1),
  printer_voice: z.string(),
  person_name: z.string().min(1),
  /** The IANA time zone of the person's browser. Only tokens sent to a browser carry it. */
  time_zone: z.string().min(1).optional(),
  eve_session: z.string().min(1).optional(),
  may_start_session: z.boolean().optional(),
});

/** What the app signs into a member's access token. apps/web/lib/agent/credentials.ts writes them. */
export type AccessTokenClaims = z.infer<typeof accessTokenClaimsSchema>;

/** The claims of a valid access token the app signed, or null when the request carries none. */
export async function verifiedAccessToken(request: Request): Promise<AccessTokenClaims | null> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return null;
  const verified = await verifyJwtHmac(token, {
    algorithm: "HS256",
    issuer: serviceOrigin(),
    audiences: [agentAccessTokenAudience],
    secret: agentAccessTokenSecret(),
  });
  if (!verified.ok) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  } catch (error) {
    throw new Error("Verified Receipty access token carried malformed JSON payload", { cause: error });
  }
  const parsed = accessTokenClaimsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Verified Receipty access token claims failed schema validation: ${parsed.error.message}`);
  }
  return parsed.data;
}

/** Who a session acts for, as eve records it. Tools and hooks read it back with actingMember(). */
export function memberAuth(claims: AccessTokenClaims) {
  return {
    authenticator: "receipty",
    principalId: claims.sub,
    principalType: "user" as const,
    attributes: {
      ownershipPeriodId: claims.printer,
      printerName: claims.printer_name,
      printerVoice: claims.printer_voice,
      personName: claims.person_name,
      ...(claims.time_zone ? { timeZone: claims.time_zone } : {}),
    },
  };
}

/** The person a session belongs to and the printer they are talking with. */
export type ActingMember = { userId: string; ownershipPeriodId: string };

type SessionCaller = {
  readonly authenticator: string;
  readonly principalId: string;
  readonly attributes: Readonly<Record<string, string | readonly string[]>>;
};

/** Reads who a session acts for from what the channel recorded when the app started it. */
export function actingMember(session: { readonly auth: { readonly initiator?: SessionCaller | null } }): ActingMember {
  const initiator = session.auth.initiator;
  const ownershipPeriodId = initiator?.attributes.ownershipPeriodId;
  if (initiator?.authenticator !== "receipty" || typeof ownershipPeriodId !== "string")
    throw new Error("This session was not started by the Receipty app, so it has no person or printer");
  return { userId: initiator.principalId, ownershipPeriodId };
}

/** Formats the current date and time in an IANA time zone. Null if the zone is unrecognized. */
export function formatLocalNow(timeZone: unknown): string | null {
  if (typeof timeZone !== "string" || !timeZone) return null;
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone, dateStyle: "full", timeStyle: "short" }).format(new Date());
  } catch {
    return null;
  }
}

/** Stable per-call idempotency key scoped to this session so step retries deduplicate without cross-session collisions. */
export function toolIdempotencyKey(ctx: { readonly session: { readonly id: string }; readonly callId: string }): string {
  return createHash("sha256").update(`${ctx.session.id}:${ctx.callId}`).digest("base64url");
}

/**
 * Resolves the Vercel Blob backend configuration for Eve's file memory.
 * Prefers a dedicated EVE_MEMORY_BLOB_* store (preserving the default `eve/memory/file` prefix);
 * otherwise falls back to the project's private Blob store under an environment-scoped prefix so
 * one-click Vercel deploys work out of the box with a single private Blob store.
 */
export function resolveMemoryBlobConfig(env: NodeJS.ProcessEnv = process.env): {
  storeId?: string;
  token?: string;
  prefix?: string;
} {
  const dedicatedStoreId = env.EVE_MEMORY_BLOB_STORE_ID;
  const dedicatedToken = env.EVE_MEMORY_BLOB_READ_WRITE_TOKEN;
  if (dedicatedStoreId || dedicatedToken) {
    return { storeId: dedicatedStoreId, token: dedicatedToken };
  }
  const sharedStoreId = env.BLOB_STORE_ID;
  const sharedToken = env.BLOB_READ_WRITE_TOKEN;
  if (sharedStoreId || sharedToken) {
    return { storeId: sharedStoreId, token: sharedToken, prefix: `${blobScope(env)}/eve/memory/file` };
  }
  throw new Error(
    "Eve's memory store is not connected. Connect a private Vercel Blob store or run `pnpm exec eve integration setup file-memory`.",
  );
}

/**
 * Shared memory provider for personal and household memories. Only local development uses volatile
 * in-memory storage; preview and production persist to private Vercel Blob storage.
 */
export function receiptyMemoryProvider() {
  const localDev =
    process.env.VERCEL_ENV === "development" ||
    (!process.env.VERCEL_ENV && process.env.NODE_ENV !== "production");
  if (localDev) return fileMemory({ backend: inMemory() });
  let resolved: MemoryDocumentBackend | undefined;
  const backend = (): MemoryDocumentBackend => (resolved ??= vercelBlob(resolveMemoryBlobConfig()));
  return fileMemory({
    backend: {
      read: (input) => backend().read(input),
      write: (input) => backend().write(input),
    },
  });
}

const requestTimeoutMs = 30_000;

/** Calls one of the app's internal routes under /api/agent. */
export async function callPrintService(route: string, body: unknown, abortSignal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(requestTimeoutMs);
  const signal = abortSignal ? AbortSignal.any([abortSignal, timeout]) : timeout;
  const headers: Record<string, string> = {
    ...(await ownDeploymentHeaders()),
    authorization: "Bearer " + agentServiceSecret(),
    "content-type": "application/json",
  };
  return fetch(serviceOrigin() + "/api/agent/" + route, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    redirect: "error",
    signal,
  });
}

/** Calls one of the app's internal routes and returns its parsed JSON body, throwing a model-readable error on failure. */
export async function printServiceJson<T>(route: string, body: unknown, abortSignal?: AbortSignal): Promise<T> {
  const response = await callPrintService(route, body, abortSignal);
  if (!response.ok) throw await printServiceError(response);
  return (await response.json()) as T;
}

/** Turns a refusal from the print service into an error the model can read and act on. */
export async function printServiceError(response: Response): Promise<Error> {
  const problem = (await response.json().catch(() => null)) as {
    detail?: string;
    errors?: { pointer: string; detail: string }[];
  } | null;
  const fieldErrors = problem?.errors?.map((error) => `${error.pointer || "/"}: ${error.detail}`).join("; ");
  return new Error(
    [problem?.detail ?? `The print service answered HTTP ${response.status}.`, fieldErrors].filter(Boolean).join(" "),
  );
}
