import { z } from "zod";

// Limits and shapes shared by the message forms in the browser, Eve's tools and the checks on the server.

export const maximumMessageCharacters = 1000;
export const maximumReplyCharacters = 280;
/** How long a slip can take replies. The composer offers these, and Off. */
export const replyWindowHours = [1, 4, 12, 24] as const;

/** Who a message goes to: every printer in the group, the printers named, or every printer one person is at. */
export const messageAudienceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }),
  z.object({ kind: z.literal("printers"), printerIds: z.array(z.uuid()).min(1).max(100) }),
  z.object({ kind: z.literal("person"), userId: z.string().min(1).max(200) }),
]);
export type MessageAudience = z.infer<typeof messageAudienceSchema>;
