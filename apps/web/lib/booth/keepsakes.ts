import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { and, asc, eq, exists, gt, inArray, isNotNull, isNull, notExists, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { keepsake, keepsakeShot, media, message, messageMedia, printJob, printerMember, printerOwnership } from "@/db/schema";
import { database } from "@/lib/database";
import { serviceOrigin } from "@/lib/environment";
import { readAiAllowance, recordAiUsage } from "@/lib/agent/usage";
import { readGroup } from "@/lib/household/groups";
import type { MessageAudience } from "@receipty/shared/message-audience";
import { messageReadableBy, resolveAudience } from "@/lib/household/messages";
import { memberPrinters } from "@/lib/household/membership";
import { deleteMediaFiles, ownUnexpiredPhoto, photoElement, readMediaBytes, type PhotoChoice } from "@/lib/media/media";
import type { PrintDocument, PrintElement } from "@receipty/shared/print-document";
import { slipFontPrints, type PhotoRasterCache } from "@/lib/print/render";
import { queueSlips, renderSlip, type RenderedSlip } from "@/lib/print/submit";
import { randomSecret, secretHash } from "@/lib/secrets";
import { writeBoothWords, type BoothTone, type BoothWords } from "./captions";
import { notifySlipRecipients } from "@/lib/household/push-notifications";

// Photo Booth keepsakes. A strip prints three photos with their captions and a code to the
// keepsake: the color photos and their clips. The code opens it for 48 hours to whoever holds
// the paper, unless the strip was for one person, who must sign in. After 48 hours only people
// who may see the strip can open it, and after 30 days no one can.

export const keepsakeGuestHours = 48;
const keepsakeLifetimeDays = 30;

export type BoothDestination =
  | { kind: "group"; groupId: string; audience: MessageAudience }
  | { kind: "printer"; printerId: string };

export type PrintStripResult = { outcome: "printed"; keepsakeId: string } | { outcome: "refused"; reason: string };

const refused = (reason: string) => ({ outcome: "refused", reason }) as const;

/** One strip: the title, the mood, the three photos with their captions, and the keepsake's code. */
function stripDocument(title: string, mood: string, shots: PhotoChoice[], captions: string[] | null, link: string): PrintDocument {
  return {
    version: 1,
    theme: "strip",
    elements: [
      { type: "heading", text: title },
      { type: "caption", text: mood },
      { type: "divider" },
      ...shots.flatMap((shot, index): PrintElement[] => [
        photoElement(shot, `Booth photo ${index + 1}`),
        ...(captions ? [{ type: "text", text: captions[index] } as const] : []),
      ]),
      { type: "qr", href: link, label: "Keep the photos" },
    ],
  };
}

/**
 * Prints a booth strip at each destination printer and keeps the photos as a keepsake. At a party
 * printer, everyone in the photos gets their own strip. `keepsakeId` comes from the browser, so
 * printing the same capture again prints nothing more.
 */
export async function printBoothStrip(
  actor: { userId: string; name: string },
  keepsakeId: string,
  destination: BoothDestination,
  partyPrinterId: string | null,
  tone: BoothTone | null,
  shots: PhotoChoice[],
  options?: { onUsageRecorded?: (ownershipPeriodId: string) => void },
): Promise<PrintStripResult> {
  if (shots.length !== 3) return refused("A strip has three photos.");
  for (const shot of shots)
    if (!(await ownUnexpiredPhoto(actor, shot))) return refused("These photos have expired. Take them again.");
  const [earlier] = await database()
    .select({ ownerUserId: keepsake.ownerUserId })
    .from(keepsake)
    .where(eq(keepsake.id, keepsakeId));
  if (earlier) return earlier.ownerUserId === actor.userId ? { outcome: "printed", keepsakeId } : refused("This strip could not be printed.");

  // Where the strips go, and which printer the booth ran from.
  let destinations: { id: string; name: string }[];
  let startingPrinterId: string;
  let sharedWithGroup: { groupId: string; audience: MessageAudience; addressedToUserId: string | null } | null = null;
  if (destination.kind === "group") {
    const group = await readGroup(actor, destination.groupId);
    if (!group) return refused("You are no longer in this group.");
    const resolved = resolveAudience(group, destination.audience);
    if (!resolved.destinations.length || (destination.audience.kind === "person" && !resolved.addressedTo))
      return refused("Choose who the strip is for.");
    const senderPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === actor.userId));
    if (!senderPrinter) throw new Error(`${actor.userId} reads group ${group.id} without a printer in it.`);
    destinations = resolved.destinations;
    startingPrinterId = senderPrinter.id;
    sharedWithGroup = {
      groupId: group.id,
      audience: destination.audience,
      addressedToUserId: resolved.addressedTo?.userId ?? null,
    };
  } else {
    const [printer] = await memberPrinters(actor.userId, destination.printerId);
    if (!printer) return refused("You are no longer at this printer.");
    destinations = [printer];
    startingPrinterId = printer.id;
  }
  const partyPrinter = partyPrinterId ? destinations.find((printer) => printer.id === partyPrinterId) : undefined;
  if (partyPrinterId && !partyPrinter) return refused("Choose the party printer from the strip's printers.");

  // The captions. The strip prints without them when the allowance is used up, the call fails, or the printer cannot print them.
  let words: BoothWords | null = null;
  let notice = "";
  if (tone) {
    if ((await readAiAllowance(startingPrinterId)).exhausted)
      notice = "The printer's AI allowance is used up this month, so the strip printed without captions.";
    else {
      let written: Awaited<ReturnType<typeof writeBoothWords>> | null = null;
      try {
        written = await writeBoothWords(await Promise.all(shots.map((shot) => readMediaBytes(shot.mediaId))), tone, Boolean(partyPrinter));
      } catch (error) {
        // The photos still print when caption generation fails. The server log keeps the cause.
        console.error("The booth's captions failed", error);
        notice = "The captions could not be written this time, so the strip printed without them.";
      }
      if (written) {
        await recordAiUsage({ eventIdempotencyKey: `booth:${keepsakeId}`, ownershipPeriodId: startingPrinterId, costUsd: written.costUsd });
        options?.onUsageRecorded?.(startingPrinterId);
        words = written.words;
      }
    }
  }
  // The model can write characters the slip font lacks, such as an emoji.
  if (words && !(await slipFontPrints([...words.captions, ...words.people].join("\n")))) {
    words = null;
    notice = "The captions had characters the printer can’t print, so the strip printed without them.";
  }

  // A strip for one person needs them to sign in, so its code carries no secret.
  const secret = sharedWithGroup?.audience.kind === "person" ? null : randomSecret();
  const link = `${serviceOrigin()}/keepsake/${keepsakeId}` + (secret ? `#${secret}` : "");
  const mood = words && tone ? `${tone} mode` : "Photo strip";
  const captions = words?.captions ?? null;
  const photoRasterCache: PhotoRasterCache = new Map();
  const partyStrips: RenderedSlip[] = [];
  if (partyPrinter) {
    for (const title of words?.people ?? [])
      partyStrips.push(
        await renderSlip(stripDocument(`For ${title}`, mood, shots, captions, link), undefined, photoRasterCache),
      );
  }
  const needsBaseStrip = !partyStrips.length || destinations.some((printer) => printer.id !== partyPrinter?.id);
  const baseStrip = needsBaseStrip
    ? await renderSlip(stripDocument("Photo Booth", mood, shots, captions, link), undefined, photoRasterCache)
    : null;
  const deliveries = destinations.flatMap((printer) =>
    printer.id === partyPrinter?.id && partyStrips.length
      ? partyStrips.map((slip) => ({ ownershipPeriodId: printer.id, slip }))
      : [{ ownershipPeriodId: printer.id, slip: baseStrip! }],
  );

  try {
    await database().transaction(async (transaction) => {
      const messageId = sharedWithGroup ? randomUUID() : undefined;
      if (sharedWithGroup && messageId)
        await transaction.insert(message).values({
          id: messageId,
          groupId: sharedWithGroup.groupId,
          senderUserId: actor.userId,
          audience: sharedWithGroup.audience.kind,
          addressedToUserId: sharedWithGroup.addressedToUserId,
          body: "Photo Booth",
        });
      await transaction.insert(keepsake).values({
        id: keepsakeId,
        ownerUserId: actor.userId,
        ownershipPeriodId: startingPrinterId,
        messageId,
        secretHash: secret ? secretHash(secret) : null,
        tone: words ? tone : null,
        notice,
        guestAccessUntil: sql`now() + make_interval(hours => ${keepsakeGuestHours})`,
        expiresAt: sql`now() + make_interval(days => ${keepsakeLifetimeDays})`,
      });
      await transaction.insert(keepsakeShot).values(
        shots.map((shot, position) => ({
          keepsakeId,
          position,
          photoMediaId: shot.mediaId,
          clipMediaId: shot.clipMediaId,
          caption: captions?.[position] ?? null,
        })),
      );
      await queueSlips(
        transaction,
        deliveries.map(({ ownershipPeriodId, slip }) => ({
          slip,
          ownershipPeriodId,
          submittedByUserId: actor.userId,
          keptInHistory: true,
          messageId,
          keepsakeId,
        })),
      );
    });
  } catch (error) {
    // A concurrent retry with the same keepsakeId rolls back its message & keepsake cleanly.
    const cause = error instanceof Error ? error.cause : undefined;
    if (cause instanceof Error && "code" in cause && cause.code === "23505") {
      const [winner] = await database()
        .select({ ownerUserId: keepsake.ownerUserId })
        .from(keepsake)
        .where(eq(keepsake.id, keepsakeId));
      if (winner) return winner.ownerUserId === actor.userId ? { outcome: "printed", keepsakeId } : refused("This strip could not be printed.");
    }
    throw error;
  }
  if (sharedWithGroup)
    notifySlipRecipients({
      senderUserId: actor.userId,
      senderName: actor.name,
      groupId: sharedWithGroup.groupId,
      printerIds: destinations.map((printer) => printer.id),
      addressedToUserId: sharedWithGroup.addressedToUserId ?? null,
      what: "a photo strip",
    });
  return { outcome: "printed", keepsakeId };
}

// Guest access. Opening the code exchanges the paper's secret for a cookie that opens this one
// keepsake until its 48 hours are up. The secret itself never leaves the browser's address bar.

const guestCookiePrefix = "receipty_keepsake_";

function guestSignature(keepsakeId: string, until: number) {
  const authSecret = process.env.BETTER_AUTH_SECRET;
  if (!authSecret || authSecret.length < 32) throw new Error("Set BETTER_AUTH_SECRET to a random secret of at least 32 characters.");
  const key = createHmac("sha256", authSecret).update("receipty keepsake guest access").digest();
  return createHmac("sha256", key).update(`${keepsakeId}.${until}`).digest("base64url");
}

export function signGuestCookieValue(keepsakeId: string, until: number): string {
  return `${until}.${guestSignature(keepsakeId, until)}`;
}

export type GuestCookie = { name: string; value: string; expires: Date };

/** The cookie for someone holding the paper, when the secret is right and the 48 hours are not up. */
export async function claimGuestAccess(keepsakeId: string, secret: string): Promise<GuestCookie | null> {
  const [found] = await database()
    .select({ guestAccessUntil: keepsake.guestAccessUntil })
    .from(keepsake)
    .where(
      and(
        eq(keepsake.id, keepsakeId),
        eq(keepsake.secretHash, secretHash(secret)),
        gt(keepsake.guestAccessUntil, sql`now()`),
        isNull(keepsake.deletedAt),
      ),
    );
  if (!found) return null;
  const until = found.guestAccessUntil.getTime();
  return { name: guestCookiePrefix + keepsakeId, value: signGuestCookieValue(keepsakeId, until), expires: found.guestAccessUntil };
}

/**
 * The keepsakes a browser's cookies open, checked against their signatures. The 48 hours are
 * checked against the database clock wherever the IDs are used (see keepsakeOpenTo).
 */
export function guestKeepsakeIds(cookies: { name: string; value: string }[]): string[] {
  const opened: string[] = [];
  for (const cookie of cookies) {
    if (!cookie.name.startsWith(guestCookiePrefix)) continue;
    const keepsakeId = cookie.name.slice(guestCookiePrefix.length);
    const [untilText, signature] = cookie.value.split(".");
    const until = Number(untilText);
    if (!Number.isSafeInteger(until) || !signature) continue;
    const expected = Buffer.from(guestSignature(keepsakeId, until));
    const given = Buffer.from(signature);
    if (expected.length === given.length && timingSafeEqual(expected, given)) opened.push(keepsakeId);
  }
  return opened;
}

/**
 * Whether a keepsake is open to a reader: its owner, whoever may read the group message it went
 * out with, the people now at the printers its strips went to when it went to no group, and a
 * guest whose cookie opens it in its first 48 hours. Nothing is open once deleted or expired.
 */
export function keepsakeOpenTo(userId: string | null, guestIds: string[]): SQL {
  const ways: SQL[] = [];
  if (userId) {
    ways.push(eq(keepsake.ownerUserId, userId));
    ways.push(
      exists(
        database()
          .select({ found: sql`1` })
          .from(message)
          .where(and(eq(message.id, keepsake.messageId), messageReadableBy(userId))),
      ),
    );
    ways.push(
      and(
        isNull(keepsake.messageId),
        exists(
          database()
            .select({ found: sql`1` })
            .from(printJob)
            .innerJoin(printerOwnership, and(eq(printerOwnership.id, printJob.ownershipPeriodId), isNull(printerOwnership.closedAt)))
            .innerJoin(printerMember, and(eq(printerMember.periodId, printJob.ownershipPeriodId), eq(printerMember.userId, userId)))
            .where(eq(printJob.keepsakeId, keepsake.id)),
        ),
      ) as SQL,
    );
  }
  if (guestIds.length)
    ways.push(and(inArray(keepsake.id, guestIds), isNotNull(keepsake.secretHash), gt(keepsake.guestAccessUntil, sql`now()`)) as SQL);
  // With no way in, nothing is open.
  const anyWay = ways.length ? (or(...ways) as SQL) : sql`false`;
  return and(gt(keepsake.expiresAt, sql`now()`), isNull(keepsake.deletedAt), anyWay) as SQL;
}

export type KeepsakeMoment = { photoMediaId: string; clipMediaId: string | null; caption: string | null };
export type KeepsakeView =
  | { kind: "gone"; reason: "expired" | "deleted" }
  | { kind: "closed"; guestWindowOpen: boolean; forOnePerson: boolean }
  | { kind: "open"; moments: KeepsakeMoment[]; notice: string; readerOwnsIt: boolean; guestUntil: Date | null };

/** What the keepsake page shows a reader. Null when there is no such keepsake. */
export async function readKeepsake(userId: string | null, keepsakeId: string, guestIds: string[]): Promise<KeepsakeView | null> {
  const [found] = await database()
    .select({
      ownerUserId: keepsake.ownerUserId,
      notice: keepsake.notice,
      expired: sql<boolean>`${keepsake.expiresAt} <= now()`,
      deleted: sql<boolean>`${keepsake.deletedAt} IS NOT NULL`,
      guestWindowOpen: sql<boolean>`${keepsake.guestAccessUntil} > now()`,
      guestAccessUntil: keepsake.guestAccessUntil,
      forOnePerson: sql<boolean>`${keepsake.secretHash} IS NULL`,
      open: sql<boolean>`${keepsakeOpenTo(userId, guestIds)}`,
    })
    .from(keepsake)
    .where(eq(keepsake.id, keepsakeId));
  if (!found) return null;
  if (found.deleted) return { kind: "gone", reason: "deleted" };
  if (found.expired) return { kind: "gone", reason: "expired" };
  if (!found.open) return { kind: "closed", guestWindowOpen: found.guestWindowOpen, forOnePerson: found.forOnePerson };
  const moments = await database()
    .select({ photoMediaId: keepsakeShot.photoMediaId, clipMediaId: keepsakeShot.clipMediaId, caption: keepsakeShot.caption })
    .from(keepsakeShot)
    .where(eq(keepsakeShot.keepsakeId, keepsakeId))
    .orderBy(asc(keepsakeShot.position));
  const readerOwnsIt = found.ownerUserId === userId;
  return {
    kind: "open",
    moments,
    notice: found.notice,
    readerOwnsIt,
    guestUntil: guestIds.includes(keepsakeId) && found.guestWindowOpen ? found.guestAccessUntil : null,
  };
}

/**
 * Deletes a keepsake's photos and clips early, at its owner's request. Strips not yet printed are
 * canceled, and the keepsake stays as a record that its photos are gone.
 */
export async function deleteKeepsake(actor: { userId: string }, keepsakeId: string): Promise<boolean> {
  const mediaIds = await database().transaction(async (transaction) => {
    const [found] = await transaction
      .update(keepsake)
      .set({ deletedAt: sql`now()` })
      .where(and(eq(keepsake.id, keepsakeId), eq(keepsake.ownerUserId, actor.userId), isNull(keepsake.deletedAt)))
      .returning({ id: keepsake.id });
    if (!found) return null;
    await transaction
      .update(printJob)
      .set({ state: "canceled", escposBytes: null })
      .where(and(eq(printJob.keepsakeId, keepsakeId), eq(printJob.state, "pending")));
    const shots = await transaction
      .delete(keepsakeShot)
      .where(eq(keepsakeShot.keepsakeId, keepsakeId))
      .returning({ photoMediaId: keepsakeShot.photoMediaId, clipMediaId: keepsakeShot.clipMediaId });
    const clipIds = shots.flatMap((shot) => (shot.clipMediaId ? [shot.clipMediaId] : []));
    const photoIds = shots.map((shot) => shot.photoMediaId);
    const deletedIds: string[] = [];
    // Delete clips before photos (clipOfMediaId FK) and skip media still referenced elsewhere.
    if (clipIds.length) {
      const deletedClips = await transaction
        .delete(media)
        .where(
          and(
            inArray(media.id, clipIds),
            notExists(transaction.select({ found: sql`1` }).from(keepsakeShot).where(eq(keepsakeShot.clipMediaId, media.id))),
            notExists(transaction.select({ found: sql`1` }).from(message).where(eq(message.photoMediaId, media.clipOfMediaId))),
          ),
        )
        .returning({ id: media.id });
      deletedIds.push(...deletedClips.map((row) => row.id));
    }
    if (photoIds.length) {
      const remainingClip = alias(media, "remaining_clip");
      const deletedPhotos = await transaction
        .delete(media)
        .where(
          and(
            inArray(media.id, photoIds),
            notExists(transaction.select({ found: sql`1` }).from(keepsakeShot).where(eq(keepsakeShot.photoMediaId, media.id))),
            notExists(transaction.select({ found: sql`1` }).from(message).where(eq(message.photoMediaId, media.id))),
            notExists(transaction.select({ found: sql`1` }).from(messageMedia).where(eq(messageMedia.mediaId, media.id))),
            notExists(transaction.select({ found: sql`1` }).from(remainingClip).where(eq(remainingClip.clipOfMediaId, media.id))),
          ),
        )
        .returning({ id: media.id });
      deletedIds.push(...deletedPhotos.map((row) => row.id));
    }
    return deletedIds;
  });
  if (!mediaIds) return false;
  await deleteMediaFiles(mediaIds);
  return true;
}
