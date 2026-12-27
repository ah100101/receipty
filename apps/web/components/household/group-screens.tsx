import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Settings } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Disclosure } from "./disclosure";
import { Avatar, GroupMosaic, PrinterName, PrinterTile } from "./identity";
import { fullModeEnabled, serviceOrigin } from "@/lib/environment";
import {
  groupInviteDocument,
  groupInviteExpiry,
  otherPeopleInGroup,
  readGroup,
  readGroupInvite,
  readJoinCandidates,
  type GroupPrinter,
  type GroupWithPrinters,
} from "@/lib/household/groups";
import { groupInviteLifetimeDays } from "@/lib/household/group-limits";
import { serializeAiAllowance } from "@/lib/agent/usage";
import { cachedAiAllowance, cachedMemberPrinters } from "@/lib/cached-reads";
import { listFeed, type FeedMessage, type FeedPage } from "@/lib/household/messages";
import { householdSession, requireFullModePerson } from "@/lib/household/session";
import { isUuid } from "@/lib/uuid";
import { GroupEntry, GroupInviteControls, GroupJoinForm, GroupNameAndPhotoForm, GroupPrinterList } from "./group-controls";
import { ClockTime } from "./clock-time";
import { ChangingWords } from "./changing-words";
import { DeliveryWords } from "./delivery-words";
import { PasskeySignIn } from "./household-controls";
import { MessageComposer } from "./message-composer";
import { MessageFeed, type FeedEntry } from "./message-feed";
import { PageHeader, TitledContent, type BackLinkTarget } from "./page-frame";
import { PaperSlip } from "./paper-slip";

// Groups belong to full mode. A person sees a group only while one of their printers is in it.

type GroupAddress = Promise<{ groupId: string }>;

/**
 * The group in the address, for someone with a printer in it. Not found for anyone else. A page's
 * header and content pass the same address, so they share one read.
 */
const memberGroup = cache(async (address: GroupAddress, nextPath?: string) => {
  const { groupId } = await address;
  const person = await requireFullModePerson(nextPath ?? (isUuid(groupId) ? `/groups/${groupId}` : undefined));
  const group = isUuid(groupId) ? await readGroup(person, groupId) : null;
  if (!group) notFound();
  return { person, group };
});

export async function backToGroup(address: GroupAddress): Promise<BackLinkTarget> {
  const { group } = await memberGroup(address);
  return { href: `/groups/${group.id}`, parent: group.name };
}

export async function GroupEntryContent() {
  const person = await requireFullModePerson("/groups/new");
  const printers = await cachedMemberPrinters(person.userId);
  if (!printers.length)
    return (
      <div className="content">
        <p>Claim a printer to create or join a group.</p>
      </div>
    );
  // .group-entry sits directly in the page column, which gives it the design's narrower page.
  return (
    <div className="content group-entry">
      <GroupEntry printers={printers} />
    </div>
  );
}

/** The collapsed delivery summary, such as "2 printed · 1 queued", in this order. */
const deliverySummaryWords = {
  printed: "printed",
  napping: "napping",
  waiting: "queued",
  offline: "offline",
  expired: "expired",
  canceled: "canceled",
};

/** One sent message: its slip, a caption, and where each printer's copy has got to. */
function FeedSlip({ entry }: { entry: FeedMessage }) {
  const summary = Object.entries(deliverySummaryWords)
    .flatMap(([state, word]) => {
      const count = entry.deliveries.filter(({ delivery }) => delivery.state === state).length;
      return count ? [count + " " + word] : [];
    })
    .join(" · ");
  return (
    <>
      {entry.boothKeepsake?.deleted ? (
        <p className="text-meta">The photos on this strip were deleted.</p>
      ) : (
        <PaperSlip document={entry.document} printer={entry.senderPrinter} slipJobId={entry.slipJobId} />
      )}
      <div className="feed-caption">
        <p className="text-meta">
          <strong>{entry.senderName}</strong>{" "}
          {entry.boothKeepsake ? "printed a booth strip" : "sent a receipt"}
          {entry.addressedToName ? " to " + entry.addressedToName : ""} ·{" "}
          <ClockTime instant={entry.createdAt} form="feed" />
        </p>
        {entry.boothKeepsake && !entry.boothKeepsake.deleted && (
          <p className="text-meta">
            <Link className="text-link" href={`/keepsake/${entry.boothKeepsake.id}`}>
              Open the keepsake
            </Link>
          </p>
        )}
        <Disclosure
          className="delivery-details"
          title={<ChangingWords state={summary}>{summary}</ChangingWords>}
          label={"Delivery details: " + summary}
        >
          <div className="delivery-list">
            {entry.deliveries.map(({ printer, delivery }) => (
              <div className="delivery" key={printer.id}>
                <PrinterTile
                  printer={printer}
                  size={20}
                  held={delivery.state === "napping" || delivery.state === "offline"}
                />
                <PrinterName name={printer.name} />
                <span className="text-meta">
                  <DeliveryWords delivery={delivery} />
                </span>
              </div>
            ))}
          </div>
        </Disclosure>
      </div>
    </>
  );
}

/** `path` is the page's own address, and `showsEarlier` says it is not on the latest slips. */
function Feed({
  page,
  path,
  showsEarlier,
  groupName,
}: {
  page: FeedPage;
  path: string;
  showsEarlier: boolean;
  groupName: string;
}) {
  const slips = page.messages.map((entry) => ({
    at: entry.createdAt,
    entry: {
      kind: "slip",
      id: entry.id,
      senderName: entry.senderName,
      senderPhotoMediaId: entry.senderPhotoMediaId,
      senderColor: entry.senderPrinter?.color,
      excerpt: entry.body || "Photo",
      sentAt: entry.createdAt,
      slip: <FeedSlip entry={entry} />,
    } satisfies FeedEntry,
  }));
  const events = page.events.map((event) => ({
    at: event.joinedAt,
    entry: { kind: "event", id: "joined-" + event.printerId, text: `${event.printerName} joined ${groupName}` } satisfies FeedEntry,
  }));
  const entries = [...slips, ...events]
    .sort((first, second) => second.at.getTime() - first.at.getTime())
    .reverse();
  const earlierHref = page.hasEarlier
    ? `${path}${path.includes("?") ? "&" : "?"}before=${page.messages.at(-1)!.id}`
    : null;
  return (
    <MessageFeed
      earlierPaging={
        earlierHref && (
          <p className="feed-paging text-meta">
            <Link className="text-link" href={earlierHref}>
              Earlier receipts
            </Link>
          </p>
        )
      }
      latestPaging={
        showsEarlier && (
          <p className="feed-paging text-meta">
            <Link className="text-link" href={path}>
              Latest receipts
            </Link>
          </p>
        )
      }
      entries={entries.map(({ entry }) => entry)}
      unsettled={page.messages.some((entry) =>
        entry.deliveries.some(({ delivery }) => delivery.state === "waiting" || delivery.state === "offline"),
      )}
    />
  );
}

type SearchParameter = string | string[] | undefined;

type ParsedPrinterTarget = {
  /** Validated UUIDs when every requested `toPrinter` value was a valid UUID; empty otherwise. */
  requestedIds: string[];
  /** Preserved raw query string (e.g. `?toPrinter=...`), keeping invalid/empty targets from widening to Everyone. */
  queryString: string;
  /** Stable URL-derived key so client navigation resets recipients without reacting to printer-list refreshes. */
  key: string;
};

function parsePrinterTarget(parameter: SearchParameter): ParsedPrinterTarget | null {
  if (parameter === undefined) return null;
  const rawValues = (Array.isArray(parameter) ? parameter : [parameter]).map((value) => value.trim());
  const allValid = rawValues.length > 0 && rawValues.every((value) => isUuid(value));
  const requestedIds = allValid ? [...new Set(rawValues)] : [];
  const params = new URLSearchParams();
  if (requestedIds.length) {
    for (const id of requestedIds) params.append("toPrinter", id);
  } else {
    params.append("toPrinter", rawValues[0] ?? "");
  }
  return {
    requestedIds,
    queryString: `?${params.toString()}`,
    key: `printers:${requestedIds.join(",")}:${rawValues.join(",")}`,
  };
}

/** The `before` address parameter, when it names a message. */
const messageIdFrom = (before: SearchParameter) =>
  isUuid(before) ? before : undefined;

const composerPrinters = (printers: GroupPrinter[]) =>
  printers.map(({ id, name, icon, color, members }) => ({ id, name, icon, color, memberUserIds: members.map((member) => member.userId) }));

function senderPrinterOf(group: GroupWithPrinters, userId: string): GroupPrinter {
  const senderPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === userId));
  if (!senderPrinter) throw new Error(`${userId} reads group ${group.id} without a printer in it.`);
  return senderPrinter;
}

/** A group's feed and composer. Everyone at a printer in the group can read and write here. */
export async function GroupScreen({
  address,
  before,
  toPrinter,
}: {
  address: GroupAddress;
  before: SearchParameter;
  toPrinter?: SearchParameter;
}) {
  const printerTarget = parsePrinterTarget(toPrinter);
  const { groupId: requestedGroupId } = await address;
  const nextPath = isUuid(requestedGroupId)
    ? `/groups/${requestedGroupId}${printerTarget?.queryString ?? ""}`
    : undefined;
  const { person, group } = await memberGroup(address, nextPath);
  const id = group.id;
  const beforeMessageId = messageIdFrom(before);
  const senderPrinter = senderPrinterOf(group, person.userId);
  const [page, allowance] = await Promise.all([
    listFeed(person, group, { beforeMessageId }),
    cachedAiAllowance(senderPrinter.id),
  ]);
  const path = `/groups/${id}${printerTarget?.queryString ?? ""}`;
  const otherPeople = otherPeopleInGroup(group, person.userId);
  return (
    <>
      <PageHeader
        icon={<GroupMosaic printerColors={group.printers.map((printer) => printer.color)} photoMediaId={group.imageMediaId} />}
        title={group.name}
        action={
          <Link
            className={buttonVariants({ variant: "ghost", className: "group-settings-link" })}
            href={`/groups/${id}/settings`}
            aria-label="Group settings"
            title="Group settings"
          >
            <Settings aria-hidden="true" />
            <span>Group settings</span>
          </Link>
        }
      />
      <Feed page={page} path={path} showsEarlier={Boolean(beforeMessageId)} groupName={group.name} />
      <MessageComposer
        groupId={id}
        groupName={group.name}
        latestSlipsPath={beforeMessageId ? path : undefined}
        printers={composerPrinters(group.printers)}
        people={otherPeople}
        initialPrinterTarget={printerTarget ? { key: printerTarget.key, printerIds: printerTarget.requestedIds } : undefined}
        voice={{
          userId: person.userId,
          printerId: senderPrinter.id,
          printerName: senderPrinter.name,
          allowance: serializeAiAllowance(allowance),
        }}
      />
    </>
  );
}

/** Slips between the reader and one other person in a group. Only the two of them see these on screen. */
export async function GroupPersonScreen({
  address,
  before,
}: {
  address: Promise<{ groupId: string; personId: string }>;
  before: SearchParameter;
}) {
  const { groupId: requestedGroupId, personId } = await address;
  const { person, group } = await memberGroup(
    address,
    isUuid(requestedGroupId) && personId ? `/groups/${requestedGroupId}/people/${personId}` : undefined,
  );
  const groupId = group.id;
  const otherPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === personId));
  const other = otherPrinter?.members.find((member) => member.userId === personId);
  if (!otherPrinter || !other || other.userId === person.userId) notFound();
  const beforeMessageId = messageIdFrom(before);
  const senderPrinter = senderPrinterOf(group, person.userId);
  const [page, allowance] = await Promise.all([
    listFeed(person, group, { withUserId: other.userId, beforeMessageId }),
    cachedAiAllowance(senderPrinter.id),
  ]);
  const path = `/groups/${groupId}/people/${other.userId}`;
  return (
    <>
      <PageHeader icon={<Avatar name={other.name} color={otherPrinter.color} photoMediaId={other.photoMediaId} />} title={other.name} />
      <Feed page={page} path={path} showsEarlier={Boolean(beforeMessageId)} groupName={group.name} />
      <MessageComposer
        groupId={groupId}
        groupName={group.name}
        latestSlipsPath={beforeMessageId && path}
        printers={composerPrinters(group.printers)}
        people={[]}
        fixedRecipient={other}
        voice={{
          userId: person.userId,
          printerId: senderPrinter.id,
          printerName: senderPrinter.name,
          allowance: serializeAiAllowance(allowance),
        }}
      />
    </>
  );
}

export async function GroupSettingsContent({ address }: { address: GroupAddress }) {
  const { person, group } = await memberGroup(address);
  const id = group.id;
  const ownPrinters = group.printers.filter((printer) => printer.members.some((member) => member.userId === person.userId));
  // The code on a real invite is made when it prints, so the previews carry a sample that opens the start page.
  const invitePreviews = Object.fromEntries(
    ownPrinters.map((printer) => [
      printer.id,
      Object.fromEntries(
        groupInviteLifetimeDays.map((days) => [
          days,
          <PaperSlip
            key={days}
            printer={printer}
            document={groupInviteDocument(group.name, groupInviteExpiry(days), serviceOrigin())}
          />,
        ]),
      ),
    ]),
  );
  return (
    <div className="content detail-content group-settings-content">
      <GroupNameAndPhotoForm
        groupId={id}
        name={group.name}
        photoMediaId={group.imageMediaId}
        printerColors={group.printers.map((printer) => printer.color)}
      />
      <div className="workspace-aside settings-sections">
        <section>
          <h2>Member printers</h2>
          <GroupPrinterList groupId={id} groupName={group.name} printers={group.printers} />
        </section>
        <section className="stack">
          <h2>Group invitation</h2>
          <GroupInviteControls groupId={id} ownPrinters={ownPrinters} previews={invitePreviews} />
        </section>
      </div>
    </div>
  );
}

/** Where a printed group invite's QR code lands. The slip's secret stays in the address fragment until the person joins. */
export async function GroupInviteScreen({ address }: { address: Promise<{ groupInviteCode: string }> }) {
  const { groupInviteCode: inviteId } = await address;
  if (!fullModeEnabled()) notFound();
  const [invite, session] = await Promise.all([isUuid(inviteId) ? readGroupInvite(inviteId) : null, householdSession()]);
  if (!invite) notFound();
  if (invite.expired)
    return (
      <TitledContent title={invite.groupName}>
        <h2>This invitation expired</h2>
        <p>Ask a group member to print another invite.</p>
      </TitledContent>
    );
  if (!session)
    return (
      <TitledContent title={invite.groupName}>
        <p>Sign in to add your printer to this group.</p>
        <PasskeySignIn staysOnPage />
      </TitledContent>
    );
  const printers = await readJoinCandidates({ userId: session.user.id }, invite.groupId);
  return (
    <TitledContent title={invite.groupName}>
      {printers.length ? (
        <GroupJoinForm inviteId={inviteId} groupId={invite.groupId} groupName={invite.groupName} printers={printers} />
      ) : (
        <>
          <h2>Claim a printer first</h2>
          <p>Come back to this receipt after joining your printer.</p>
        </>
      )}
    </TitledContent>
  );
}
