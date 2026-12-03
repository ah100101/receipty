import { createHmac, timingSafeEqual } from "node:crypto";
import { SignJWT } from "jose";
import { serviceOrigin } from "@/lib/environment";

// Eve runs as its own service. Two credentials connect it to this app, and both come from the
// auth secret, so an installation has nothing extra to configure:
// - a person's browser shows the agent a short-lived access token that this app signs, and
// - the agent shows this app a service secret when it calls the internal routes under /api/agent.
// agent/lib/receipty.ts derives the same two values. Change the labels there too.

function derivedSecret(purpose: string): string {
  const authSecret = process.env.BETTER_AUTH_SECRET;
  if (!authSecret || authSecret.length < 32)
    throw new Error("Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.");
  return createHmac("sha256", authSecret).update(purpose).digest("base64url");
}

export const agentAccessTokenAudience = "receipty-agent";
const accessTokenLifetime = "10 minutes";

export type AgentAccessTokenClaims = {
  userId: string;
  /** The agent greets the person by name and speaks as the printer. */
  personName: string;
  ownershipPeriodId: string;
  printerName: string;
  /** How the people at the printer want the agent to sound. May be empty. */
  printerVoice: string;
  /** The IANA time zone of the person's browser. Only tokens for a browser carry it. */
  timeZone?: string;
  /** The person's existing chat for this printer. The agent refuses any other session. */
  eveSessionId?: string;
  /** Only this app's server asks the agent to start a session. A token sent to a browser never carries this. */
  mayStartSession?: boolean;
};

/** A token that lets its holder talk to the agent as one person about one printer. */
export function signAgentAccessToken(claims: AgentAccessTokenClaims): Promise<string> {
  return new SignJWT({
    person_name: claims.personName,
    printer: claims.ownershipPeriodId,
    printer_name: claims.printerName,
    printer_voice: claims.printerVoice,
    time_zone: claims.timeZone,
    eve_session: claims.eveSessionId,
    may_start_session: claims.mayStartSession || undefined,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(serviceOrigin())
    .setAudience(agentAccessTokenAudience)
    .setSubject(claims.userId)
    .setIssuedAt()
    .setExpirationTime(accessTokenLifetime)
    .sign(new TextEncoder().encode(derivedSecret("receipty agent access tokens")));
}

/** True when the request carries the agent service's secret. */
export function fromAgentService(request: Request): boolean {
  const presented = Buffer.from(/^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "");
  const expected = Buffer.from(derivedSecret("receipty agent service"));
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}
