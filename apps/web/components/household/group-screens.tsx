import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Settings } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Disclosure } from "./disclosure";
import { Avatar, GroupMosaic, PrinterTile } from "./identity";
import { fullModeEnabled } from "@/lib/environment";
import { readGroup, readGroupInvite, readJoinCandidates, type GroupPrinter } from "@/lib/household/groups";
import { memberPrinters } from "@/lib/household/membership";
import { listFeed, type FeedDelivery, type FeedMessage, type FeedPage } from "@/lib/household/messages";
import { clockTimeLabel, timeZoneLabel } from "@/lib/household/printer-identity";
import { householdSession, requireFullModePerson } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { GroupEntry, GroupInviteControls, GroupJoinForm, GroupNameForm, GroupPrinterList } from "./group-controls";
import { PasskeySignIn } from "./household-controls";
import { MessageComposer } from "./message-composer";
import { MessageFeed } from "./message-feed";
import { PageHeader, TitledContent, type BackLinkTarget } from "./page-frame";
import { PaperSlip } from "./paper-slip";
import { timeAgo, timeUntil } from "./screens";

// Groups belong to full mode. A person sees a group only while one of their printers is in it.

type GroupAddress = Promise<{ groupId: string }>;

/**
 * The group in the address, for someone with a printer in it. Not found for anyone else. A page's
 * header and content pass the same address, so they share one read.
 */
const memberGroup = cache(async (address: GroupAddress) => {
  const { groupId } = await address;
  const person = await requireFullModePerson();
  const group = uuidPattern.test(groupId) ? await readGroup(person, groupId) : null;
  if (!group) notFound();
  return { person, group };
});

export async function backToGroup(address: GroupAddress): Promise<BackLinkTarget> {
  const { group } = await memberGroup(address);
  return { href: `/groups/${group.id}`, parent: group.name };
}

export async function GroupEntryContent() {
  const person = await requireFullModePerson();
  const printers = await memberPrinters(person.userId);
  return (
    <div className="content stack">
      {printers.length ? <GroupEntry printers={printers} /> : <p>Claim a printer to create or join a group.</p>}
    </div>
  );
}

// The delivery words come from docs/design.md. "Printed" means USB accepted the bytes.
const outcomeSummaryWords = { printed: "printed", napping: "napping", queued: "queued", expired: "expired", canceled: "canceled" };

function deliveryStatus(delivery: FeedDelivery) {
  switch (delivery.outcome) {
    case "printed":
      return "Printed " + timeAgo(delivery.printedAt);
    case "napping":
      return `Napping, prints at ${clockTimeLabel(delivery.quietEnd)} ${timeZoneLabel(delivery.timeZone)}`;
    case "queued":
      return "Waiting to print";
    case "expired":
      return "Expired after 7 days";
    case "canceled":
      return "Canceled";
  }
}

/** One sent message: its slip, a caption, and where each printer's copy has got to. */
function FeedSlip({ entry }: { entry: FeedMessage }) {
  const summary = Object.entries(outcomeSummaryWords)
    .flatMap(([outcome, word]) => {
      const count = entry.deliveries.filter((delivery) => delivery.outcome === outcome).length;
      return count ? [count + " " + word] : [];
    })
    .join(" · ");
  return (
    <>
      {entry.boothKeepsake?.deleted ? (
        <p className="text-meta">The photos on this strip were deleted.</p>
      ) : (
        <PaperSlip document={entry.document} printer={entry.senderPrinter} />
      )}
      <div className="feed-caption">
        <p className="text-meta">
          <strong>{entry.senderName}</strong>{" "}
          {entry.boothKeepsake ? "printed a booth strip" : entry.sharesDigest ? "shared a reply digest" : "sent a slip"}
          {entry.addressedToName ? " to " + entry.addressedToName : ""} · {timeAgo(entry.createdAt)}
        </p>
        {entry.boothKeepsake && !entry.boothKeepsake.deleted && (
          <p className="text-meta">
            <Link className="text-link" href={`/keepsake/${entry.boothKeepsake.id}`}>
              Open the keepsake
            </Link>
          </p>
        )}
        {entry.replyWindow && (
          <p className="text-meta">
            {entry.replyWindow.open
              ? `Replies close in ${timeUntil(entry.replyWindow.closesAt)}. People reply from the paper slip.`
              : `Replies closed · ${entry.replyWindow.replyCount} ${entry.replyWindow.replyCount === 1 ? "reply" : "replies"}`}
          </p>
        )}
        <Disclosure className="delivery-details" title={summary} label={"Delivery details: " + summary}>
          <div className="delivery-list">
            {entry.deliveries.map((delivery) => (
              <div className="delivery" key={delivery.printer.id}>
                <PrinterTile printer={delivery.printer} size={20} held={delivery.outcome === "napping"} />
                <span className="font-printer">{delivery.printer.name}</span>
                <span className="text-meta">{deliveryStatus(delivery)}</span>
              </div>
            ))}
          </div>
        </Disclosure>
      </div>
    </>
  );
}

/** `path` is the page's own address, and `showsEarlier` says it is not on the latest slips. */
function Feed({ page, path, showsEarlier }: { page: FeedPage; path: string; showsEarlier: boolean }) {
  const earlierHref = page.hasEarlier ? `${path}?before=${page.messages.at(-1)!.id}` : null;
  return (
    <MessageFeed
      paging={
        (showsEarlier || earlierHref) && (
          <p className="feed-paging text-meta">
            {showsEarlier && (
              <Link className="text-link" href={path}>
                Latest slips
              </Link>
            )}
            {showsEarlier && earlierHref && " · "}
            {earlierHref && (
              <Link className="text-link" href={earlierHref}>
                Earlier slips
              </Link>
            )}
          </p>
        )
      }
      entries={page.messages.map((entry) => ({
        id: entry.id,
        senderName: entry.senderName,
        senderColor: entry.senderPrinter?.color,
        excerpt: entry.body || "Photo",
        sentAgo: timeAgo(entry.createdAt),
        slip: <FeedSlip entry={entry} />,
      }))}
      unsettled={page.messages.some((entry) => entry.deliveries.some((delivery) => delivery.outcome === "queued"))}
    />
  );
}

type SearchParameter = string | string[] | undefined;

/** The `before` address parameter, when it names a message. */
const messageIdFrom = (before: SearchParameter) =>
  typeof before === "string" && uuidPattern.test(before) ? before : undefined;

const composerPrinters = (printers: GroupPrinter[]) =>
  printers.map(({ id, name, icon, color, members }) => ({ id, name, icon, color, memberUserIds: members.map((member) => member.userId) }));

/** A group's feed and composer. Everyone at a printer in the group can read and write here. */
export async function GroupScreen({ address, before }: { address: GroupAddress; before: SearchParameter }) {
  const { person, group } = await memberGroup(address);
  const id = group.id;
  const beforeMessageId = messageIdFrom(before);
  const page = await listFeed(person, id, { beforeMessageId });
  if (!page) notFound();
  const path = `/groups/${id}`;
  const otherPeople = [...new Map(group.printers.flatMap((printer) => printer.members).map((member) => [member.userId, member])).values()]
    .filter((member) => member.userId !== person.userId)
    .sort((first, second) => first.name.localeCompare(second.name));
  return (
    <>
      <PageHeader
        icon={<GroupMosaic printerColors={group.printers.map((printer) => printer.color)} />}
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
      <Feed page={page} path={path} showsEarlier={Boolean(beforeMessageId)} />
      <MessageComposer
        groupId={id}
        groupName={group.name}
        latestSlipsPath={beforeMessageId && path}
        printers={composerPrinters(group.printers)}
        people={otherPeople}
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
  const { personId } = await address;
  const { person, group } = await memberGroup(address);
  const groupId = group.id;
  const otherPrinter = group.printers.find((printer) => printer.members.some((member) => member.userId === personId));
  const other = otherPrinter?.members.find((member) => member.userId === personId);
  if (!otherPrinter || !other || other.userId === person.userId) notFound();
  const beforeMessageId = messageIdFrom(before);
  const page = await listFeed(person, groupId, { withUserId: other.userId, beforeMessageId });
  if (!page) notFound();
  const path = `/groups/${groupId}/people/${other.userId}`;
  return (
    <>
      <PageHeader icon={<Avatar name={other.name} color={otherPrinter.color} />} title={other.name} />
      <Feed page={page} path={path} showsEarlier={Boolean(beforeMessageId)} />
      <MessageComposer
        groupId={groupId}
        groupName={group.name}
        latestSlipsPath={beforeMessageId && path}
        printers={composerPrinters(group.printers)}
        people={[]}
        fixedRecipient={other}
      />
    </>
  );
}

export async function GroupSettingsContent({ address }: { address: GroupAddress }) {
  const { person, group } = await memberGroup(address);
  const id = group.id;
  const ownPrinterIds = new Set((await memberPrinters(person.userId)).map((printer) => printer.id));
  return (
    <div className="content stack">
      <GroupNameForm groupId={id} name={group.name} />
      <section className="stack">
        <h2>Member printers</h2>
        <GroupPrinterList groupId={id} groupName={group.name} printers={group.printers} />
      </section>
      <section className="stack">
        <h2>Group invitation</h2>
        <GroupInviteControls groupId={id} ownPrinters={group.printers.filter((printer) => ownPrinterIds.has(printer.id))} />
      </section>
    </div>
  );
}

/** Where a printed group invite's QR code lands. The slip's secret stays in the address fragment until the person joins. */
export async function GroupInviteScreen({ address }: { address: Promise<{ groupInviteCode: string }> }) {
  const { groupInviteCode: inviteId } = await address;
  if (!fullModeEnabled()) notFound();
  const invite = uuidPattern.test(inviteId) ? await readGroupInvite(inviteId) : null;
  if (!invite) notFound();
  if (invite.expired)
    return (
      <TitledContent title={invite.groupName}>
        <h2>This invitation expired</h2>
        <p>Ask a group member to print another invite.</p>
      </TitledContent>
    );
  const session = await householdSession();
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
          <p>Come back to this slip after joining your printer.</p>
        </>
      )}
    </TitledContent>
  );
}
