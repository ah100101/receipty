"use server";
import { z } from "zod";
import { householdSession } from "./session";
import { deletePushSubscription, savePushSubscription } from "./push-notifications";

// The Account page's notification setting. A browser that turns notifications on gives its push
// service's address and keys, which only the signed-in person's slips use.

const browserPushSubscriptionSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(200) }),
});

async function signedInUserId() {
  const session = await householdSession();
  if (!session) throw new Error("Sign in again to change notifications.");
  return session.user.id;
}

/** Turns on notifications for this browser. */
export async function turnOnNotificationsAction(subscription: unknown) {
  const parsed = browserPushSubscriptionSchema.safeParse(subscription);
  if (!parsed.success) throw new Error("This browser gave an address for notifications that Receipty cannot use.");
  await savePushSubscription(await signedInUserId(), parsed.data);
}

/** Turns off notifications for this browser. */
export async function turnOffNotificationsAction(endpoint: string) {
  await deletePushSubscription(await signedInUserId(), endpoint);
}
