import { z } from "zod";

/** Who a message goes to: every printer in the group, the printers named, or every printer one person is at. */
export const messageAudienceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("everyone") }),
  z.object({ kind: z.literal("printers"), printerIds: z.array(z.uuid()).min(1).max(100) }),
  z.object({ kind: z.literal("person"), userId: z.string().min(1).max(200) }),
]);
export type MessageAudience = z.infer<typeof messageAudienceSchema>;
