import { ForbiddenError, type AuthFn } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { memberAuth, verifiedAccessToken } from "../lib/receipty";

// Who may reach the agent's HTTP routes. eve checks that a caller is signed in but keeps no list
// of who owns which session, so this file does both: it accepts only the short-lived tokens the
// Receipty app signs, and holds each token to the one conversation it was signed for.

const sessionRoute = /\/v1\/session(?:\/([^/]+))?/;

const receiptyMember: AuthFn<Request> = async (request) => {
  const claims = await verifiedAccessToken(request);
  if (!claims) return null;
  const requestedSessionId = sessionRoute.exec(new URL(request.url).pathname)?.[1];
  const allowed = requestedSessionId ? claims.eve_session === requestedSessionId : claims.may_start_session === true;
  if (!allowed) throw new ForbiddenError({ message: "This sign-in is not for that conversation." });
  return memberAuth(claims);
};

export default eveChannel({
  auth: [receiptyMember],
  // The chat sends text only. Refusing attachments also means no sandbox ever starts.
  uploadPolicy: "disabled",
});
