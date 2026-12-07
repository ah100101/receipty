import { ForbiddenError, TooManyRequestsError, type AuthFn } from "eve/channels/auth";
import { defaultEveAuth, eveChannel } from "eve/channels/eve";
import { formatLocalNow, memberAuth, printServiceJson, verifiedAccessToken } from "../lib/receipty";

// Who may reach the agent's HTTP routes. eve checks that a caller is signed in but keeps no list
// of who owns which session, so this file does both: it accepts only the short-lived tokens the
// Receipty app signs, and holds each token to the one conversation it was signed for.

const sessionRoute = /\/v1\/session(?:\/([^/]+))?/;

const receiptyMember: AuthFn<Request> = async (request) => {
  const claims = await verifiedAccessToken(request);
  if (!claims) return null;
  const rawSessionId = sessionRoute.exec(new URL(request.url).pathname)?.[1];
  let requestedSessionId: string | undefined;
  if (rawSessionId) {
    try {
      requestedSessionId = decodeURIComponent(rawSessionId);
    } catch {
      throw new ForbiddenError({ message: "This sign-in is not for that conversation." });
    }
  }
  const allowed = requestedSessionId ? claims.eve_session === requestedSessionId : claims.may_start_session === true;
  if (!allowed) throw new ForbiddenError({ message: "This sign-in is not for that conversation." });
  return memberAuth(claims);
};

const maximumAttachmentBytesForVercelPayload = 3_000_000;

export default eveChannel({
  auth: [receiptyMember],
  uploadPolicy: {
    maxBytes: maximumAttachmentBytesForVercelPayload,
    allowedMediaTypes: [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
      "application/pdf",
      "text/plain",
      "text/markdown",
      "text/csv",
    ],
  },
  // Checks monthly allowance before admitting a turn (avoiding TurnFailedError noise) and injects
  // current local date/time per turn via ephemeral clientContext so the system prompt prefix stays cached.
  async onMessage(ctx) {
    const auth = defaultEveAuth(ctx);
    const ownershipPeriodId = auth?.attributes.ownershipPeriodId;
    const personName = auth?.attributes.personName;
    if (!auth || typeof ownershipPeriodId !== "string" || typeof personName !== "string") {
      throw new Error("Authenticated eve message is missing required ownershipPeriodId or personName attributes.");
    }
    const allowance = await printServiceJson<{ exhausted: boolean }>("allowance", { ownershipPeriodId });
    if (allowance.exhausted)
      throw new TooManyRequestsError({ message: "This printer has used its AI allowance for the month." });
    const timeZone = auth.attributes.timeZone;
    const localNow = formatLocalNow(timeZone);
    return {
      auth,
      clientContext: localNow && typeof timeZone === "string"
        ? [`${personName}'s time zone is ${timeZone}, where it is now ${localNow}.`]
        : [],
    };
  },
});
