import { timingSafeEqual } from "node:crypto";
import { SignJWT } from "jose";
import {
  agentAccessTokenAudience,
  agentAccessTokenSecret,
  agentServiceSecret,
} from "@receipty/shared/agent-credentials";
import { serviceOrigin } from "@/lib/environment";
import { secretHash } from "@/lib/secrets";

export { agentAccessTokenAudience };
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
    .sign(new TextEncoder().encode(agentAccessTokenSecret()));
}

/** True when the request carries the agent service's secret. */
export function fromAgentService(request: Request): boolean {
  const token = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return false;
  return timingSafeEqual(Buffer.from(secretHash(token)), Buffer.from(secretHash(agentServiceSecret())));
}
