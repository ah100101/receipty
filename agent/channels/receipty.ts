import { randomUUID } from "node:crypto";
import { defineChannel, POST } from "eve/channels";
import { z } from "zod";
import { memberAuth, verifiedAccessToken } from "../lib/receipty";

// Continuing an earlier chat. The app sends the chat's saved turns, and eve starts a session that
// already holds them ("Start from prior history" in eve's channel docs). The person's browser then
// opens the session like any other, with a token for it alone. eve's docs say never to take history
// from a client: only the app's server signs tokens that may start a session, so no browser can call this.

const noStore = { "cache-control": "no-store" } as const;
const entryId = z.string().min(1).max(100);
const continuedChatSchema = z.strictObject({
  history: z
    .array(
      z.union([
        z.strictObject({ id: entryId, role: z.literal("user"), text: z.string().min(1) }),
        z.strictObject({
          id: entryId,
          role: z.literal("assistant"),
          parts: z
            .array(
              z.union([
                z.strictObject({ type: z.literal("text"), text: z.string().min(1) }),
                // A slip Eve printed, as the print call it made.
                z.strictObject({
                  type: z.literal("tool"),
                  name: z.literal("print_on_my_printer"),
                  input: z.strictObject({ document: z.record(z.string(), z.json()) }),
                  output: z.strictObject({ id: z.uuid() }),
                }),
              ]),
            )
            .min(1),
        }),
      ]),
    )
    .min(1)
    // The app sends at most the last 40 turns, two entries each.
    .max(80),
});

export default defineChannel<undefined, void, { occurrenceId: string }>({
  audience: () => "private",
  // A scheduled task's run (agent/schedules/tasks.ts) starts its own session, one per occurrence,
  // so a retried occurrence reaches the session its first attempt started.
  async receive({ message, target, ...send }, { from }) {
    if (typeof target.occurrenceId !== "string" || !target.occurrenceId)
      throw new Error("A scheduled task arrived without its occurrence.");
    return await from("scheduled-task:" + target.occurrenceId).send(message, send);
  },
  routes: [
    POST("/eve/v1/receipty/continued-chats", async (request, { from }) => {
      const claims = await verifiedAccessToken(request);
      if (!claims) return Response.json({ detail: "Sign in again." }, { status: 401, headers: noStore });
      if (claims.may_start_session !== true)
        return Response.json({ detail: "This sign-in cannot start a chat." }, { status: 403, headers: noStore });
      let json: unknown;
      try {
        json = await request.json();
      } catch {
        return Response.json({ detail: "The request body is not valid JSON." }, { status: 400, headers: noStore });
      }
      const body = continuedChatSchema.safeParse(json);
      if (!body.success) return Response.json({ detail: z.prettifyError(body.error) }, { status: 422, headers: noStore });
      // Each continuation is a new conversation, so it gets an address no session has used.
      const { created, session } = await from("continued-chat:" + randomUUID()).create({
        auth: memberAuth(claims),
        history: body.data.history,
      });
      if (!created) throw new Error("A new continued-chat address already had a session.");
      return Response.json({ eveSessionId: session.id }, { status: 201, headers: noStore });
    }),
  ],
});
