import { createHash } from "node:crypto";
import { after } from "next/server";
import { and, desc, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { printerMember, printerOwnership, pushSubscription } from "@/db/schema";
import { database } from "@/lib/database";
import { pushNotificationKeys, serviceOrigin } from "@/lib/environment";
import { PushServiceRefusal, resolvePushContact, sendWebPush } from "@/lib/web-push";

// Notifications on people's phones and computers when someone sends them a slip, through each
// browser's push service with Web Push (lib/web-push.ts), as Next's progressive web app guide shows:
// https://nextjs.org/docs/app/guides/progressive-web-apps

/** Safe public fallback contact when running on localhost without VAPID_SUBJECT. */
const defaultPushContact = "https://github.com/ah100101/receipty";
const maxSubscriptionsPerUser = 20;

/** What a browser gives when a person turns on notifications. */
export type BrowserPushSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Remembers a browser where this person turned on notifications, keeping up to 20 most recent per person. */
export async function savePushSubscription(userId: string, subscription: BrowserPushSubscription) {
  const { endpoint, keys } = subscription;
  await database().transaction(async (transaction) => {
    await transaction
      .insert(pushSubscription)
      .values({ endpoint, userId, p256dh: keys.p256dh, auth: keys.auth })
      .onConflictDoUpdate({
        target: pushSubscription.endpoint,
        set: { userId, p256dh: keys.p256dh, auth: keys.auth, createdAt: sql`now()` },
      });
    const kept = await transaction
      .select({ endpoint: pushSubscription.endpoint })
      .from(pushSubscription)
      .where(eq(pushSubscription.userId, userId))
      .orderBy(desc(pushSubscription.createdAt), desc(pushSubscription.endpoint))
      .limit(maxSubscriptionsPerUser);
    if (kept.length === maxSubscriptionsPerUser) {
      await transaction
        .delete(pushSubscription)
        .where(
          and(
            eq(pushSubscription.userId, userId),
            notInArray(pushSubscription.endpoint, kept.map((row) => row.endpoint)),
          ),
        );
    }
  });
}

export function pushEndpointHash(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}

/** SHA-256 hex digests of the push endpoints registered for this person, so the browser can verify ownership without exposing other devices. */
export async function listOwnPushSubscriptionHashes(userId: string): Promise<string[]> {
  const rows = await database()
    .select({ endpoint: pushSubscription.endpoint })
    .from(pushSubscription)
    .where(eq(pushSubscription.userId, userId));
  return rows.map((row) => pushEndpointHash(row.endpoint));
}

/** Forgets a browser where this person turned notifications off. */
export async function deletePushSubscription(userId: string, endpoint: string) {
  await database()
    .delete(pushSubscription)
    .where(and(eq(pushSubscription.endpoint, endpoint), eq(pushSubscription.userId, userId)));
}

/** A new slip from a person, on its way to printers. */
export type SentSlip = {
  senderUserId: string;
  senderName: string;
  groupId: string;
  printerIds: string[];
  /** Set when the slip is for one person. Only they hear about it. */
  addressedToUserId: string | null;
  /** How the notification names it: "a receipt", "a photo", or "a photo strip". */
  what: string;
};

/**
 * Tells the people a new slip is for that it is printing, on each browser where they turned on
 * notifications. It runs after the response, so a slow push service never holds up sending. The
 * words stay on paper: a notification says only who sent it and where it prints.
 */
export function notifySlipRecipients(slip: SentSlip) {
  const keys = pushNotificationKeys();
  if (!keys) return;
  const contact = resolvePushContact(process.env.VAPID_SUBJECT, serviceOrigin(), defaultPushContact);
  after(async () => {
    const recipients = await database()
      .select({ userId: printerMember.userId, printerName: printerOwnership.name })
      .from(printerMember)
      .innerJoin(printerOwnership, eq(printerOwnership.id, printerMember.periodId))
      .where(
        and(
          inArray(printerMember.periodId, slip.printerIds),
          ne(printerMember.userId, slip.senderUserId),
          slip.addressedToUserId ? eq(printerMember.userId, slip.addressedToUserId) : undefined,
        ),
      );
    // A person at two of the printers hears about it once, naming the first.
    const printerNameByUserId = new Map<string, string>();
    for (const { userId, printerName } of recipients)
      if (!printerNameByUserId.has(userId)) printerNameByUserId.set(userId, printerName);
    if (!printerNameByUserId.size) return;
    const subscriptions = await database()
      .select()
      .from(pushSubscription)
      .where(inArray(pushSubscription.userId, [...printerNameByUserId.keys()]));
    const results = await Promise.allSettled(
      subscriptions.map(async (subscription) => {
        const notification = {
          title: `${slip.senderName} sent you ${slip.what}`,
          body: `Printing on ${printerNameByUserId.get(subscription.userId)}.`,
          url: slip.addressedToUserId
            ? `/groups/${slip.groupId}/people/${slip.senderUserId}`
            : `/groups/${slip.groupId}`,
        };
        try {
          await sendWebPush(subscription, JSON.stringify(notification), { keys, contact }, 24 * 60 * 60);
        } catch (error) {
          // The push service says this browser no longer takes notifications, so stop sending to it.
          if (error instanceof PushServiceRefusal && (error.statusCode === 404 || error.statusCode === 410))
            await deletePushSubscription(subscription.userId, subscription.endpoint);
          else throw error;
        }
      }),
    );
    const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
    if (failures.length) throw new AggregateError(failures, `${failures.length} of ${results.length} notifications could not be sent.`);
  });
}
