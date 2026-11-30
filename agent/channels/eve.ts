import { extractBearerToken, ForbiddenError, verifyJwtHmac, type AuthFn } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { accessTokenAudience, accessTokenSecret, serviceOrigin } from "../lib/printswarm";

// Who may reach the agent's HTTP routes. eve checks that a caller is signed in but keeps no list
// of who owns which session, so this file does both: it accepts only the short-lived tokens the
// Printswarm app signs, and holds each token to the one conversation it was signed for.

const sessionRoute = /\/v1\/session(?:\/([^/]+))?/;

const printswarmMember: AuthFn<Request> = async (request) => {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) return null;
  const verified = await verifyJwtHmac(token, {
    algorithm: "HS256",
    issuer: serviceOrigin(),
    audiences: [accessTokenAudience],
    secret: accessTokenSecret(),
  });
  if (!verified.ok) return null;
  const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")) as {
    sub: string;
    printer: string;
    printer_name: string;
    printer_voice: string;
    person_name: string;
    eve_session?: string;
    may_start_session?: boolean;
  };
  const requestedSessionId = sessionRoute.exec(new URL(request.url).pathname)?.[1];
  const allowed = requestedSessionId ? claims.eve_session === requestedSessionId : claims.may_start_session === true;
  if (!allowed) throw new ForbiddenError({ message: "This sign-in is not for that conversation." });
  return {
    authenticator: "printswarm",
    principalId: claims.sub,
    principalType: "user",
    attributes: {
      ownershipPeriodId: claims.printer,
      printerName: claims.printer_name,
      printerVoice: claims.printer_voice,
      personName: claims.person_name,
    },
  };
};

export default eveChannel({
  auth: [printswarmMember],
  // The chat sends text only. Refusing attachments also means no sandbox ever starts.
  uploadPolicy: "disabled",
});
