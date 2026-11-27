"use client";
import { useReview } from "./review";
import { hasGroupAccess, printAvailability } from "@/lib/prototype/data";
import { PROTOTYPE_NOW, type FeedEntry, type PersonId } from "@/lib/prototype/fixtures";
import type { PrintDocument } from "@/lib/prototype/print-document";
import { updateReview } from "./review";
export type Destination = { groupId?: string; printerId?: string; personId?: string };
export function useDestination({ groupId, printerId, personId }: Destination) {
  const review = useReview();
  const { data, owned, mode, scenario } = review;
  const group = data.groups.find((g) => g.id === groupId && hasGroupAccess(g, owned));
  const printer = owned.find((p) => p.id === printerId);
  const targets = group
    ? data.printers.filter((p) => group.printerIds.includes(p.id))
    : printer
      ? [printer]
      : [];
  const recipients = targets.filter((p) => !personId || p.members.includes(personId as PersonId));
  const allowed = !!recipients.length && mode !== "service" && scenario !== "guest";
  const base = groupId ? "/groups/" + groupId : "/printers/" + printerId;
  return {
    ...review,
    group,
    printer,
    targets,
    recipients,
    allowed,
    base,
    home: base + (personId ? "/people/" + personId : ""),
  };
}
export function submitSlip(input: {
  document: PrintDocument;
  destinations: string[];
  viewer: PersonId;
  scenario: string;
  groupId?: string;
  personId?: PersonId;
  deadline?: number;
  copies?: Record<string, number>;
  partyDocuments?: Record<string, PrintDocument[]>;
  id?: string;
  action?: string;
  privateOwner?: PersonId;
}) {
  const id = input.id ?? "send-" + crypto.randomUUID();
  updateReview((data) => {
    if (data.feed.some((entry) => entry.id === id)) return data;
    const targets = data.printers.filter((p) => input.destinations.includes(p.id));
    if (!targets.length) throw new Error("Select a printer before printing.");
    const entry: FeedEntry = {
      id,
      created: PROTOTYPE_NOW,
      author: input.viewer,
      document: input.document,
      groupId: input.groupId,
      personId: input.personId,
      deadline: input.deadline,
      privateOwner: input.privateOwner,
      eligible: input.personId
        ? [input.personId]
        : Array.from(new Set(targets.flatMap((p) => p.members))),
      action: input.action ?? "sent a slip",
      deliveries: targets.map((p) => ({
        printerId: p.id,
        ...printAvailability(p, input.scenario),
        copies: input.copies?.[p.id],
        documents: input.partyDocuments?.[p.id],
      })),
    };
    entry.subset =
      !!input.groupId &&
      targets.length !== data.groups.find((g) => g.id === input.groupId)?.printerIds.length;
    entry.privateAccount = input.privateOwner
      ? (data.freshAccounts.includes(input.privateOwner) ? "new/" : "") + input.privateOwner
      : undefined;
    entry.eligibleAccounts = entry.eligible?.map(
      (person) => (data.freshAccounts.includes(person) ? "new/" : "") + person,
    );
    return { ...data, feed: [entry, ...data.feed] };
  });
  return id;
}
