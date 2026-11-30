import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PrinterTile } from "@/components/printswarm/identity";
import { fullModeEnabled } from "@/lib/environment";
import { readGroup, readGroupInvite, readJoinCandidates } from "@/lib/household/groups";
import { memberPrinters } from "@/lib/household/membership";
import { householdSession } from "@/lib/household/session";
import { uuidPattern } from "@/lib/household/store";
import { GroupEntry, GroupInviteControls, GroupJoinForm, GroupNameForm, GroupPrinterList } from "./group-controls";
import { PasskeySignIn } from "./household-controls";
import { Screen } from "./screens";

// Groups belong to full mode. A person sees a group only while one of their printers is in it.

async function signedInPerson() {
  if (!fullModeEnabled()) notFound();
  const session = await householdSession();
  if (!session) redirect("/");
  return { userId: session.user.id, name: session.user.name };
}

export async function GroupEntryScreen() {
  const person = await signedInPerson();
  const printers = await memberPrinters(person.userId);
  return (
    <Screen title="Groups">
      {printers.length ? <GroupEntry printers={printers} /> : <p>Claim a printer to create or join a group.</p>}
      <Link className="text-link" href="/account">
        Account
      </Link>
    </Screen>
  );
}

export async function GroupScreen({ id }: { id: string }) {
  const person = await signedInPerson();
  const group = uuidPattern.test(id) ? await readGroup(person, id) : null;
  if (!group) notFound();
  return (
    <Screen title={group.name}>
      <section className="stack">
        <h2>Printers in this group</h2>
        <ul className="household-members">
          {group.printers.map((printer) => (
            <li key={printer.id} className="row">
              <PrinterTile printer={printer} />
              <span>
                <span className="font-printer">{printer.name}</span>{" "}
                <span className="text-meta">· {printer.memberNames.join(", ")}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <Link className="text-link" href={`/groups/${id}/settings`}>
        Group settings
      </Link>
      <Link className="text-link" href="/account">
        Account
      </Link>
    </Screen>
  );
}

export async function GroupSettingsScreen({ id }: { id: string }) {
  const person = await signedInPerson();
  const group = uuidPattern.test(id) ? await readGroup(person, id) : null;
  if (!group) notFound();
  const ownPrinterIds = new Set((await memberPrinters(person.userId)).map((printer) => printer.id));
  return (
    <Screen title="Group settings">
      <GroupNameForm groupId={id} name={group.name} />
      <section className="stack">
        <h2>Member printers</h2>
        <GroupPrinterList groupId={id} groupName={group.name} printers={group.printers} />
      </section>
      <section className="stack">
        <h2>Group invitation</h2>
        <GroupInviteControls groupId={id} ownPrinters={group.printers.filter((printer) => ownPrinterIds.has(printer.id))} />
      </section>
      <Link className="text-link" href={`/groups/${id}`}>
        {group.name}
      </Link>
    </Screen>
  );
}

/** Where a printed group invite's QR code lands. The slip's secret stays in the address fragment until the person joins. */
export async function GroupInviteScreen({ inviteId }: { inviteId: string }) {
  if (!fullModeEnabled()) notFound();
  const invite = uuidPattern.test(inviteId) ? await readGroupInvite(inviteId) : null;
  if (!invite) notFound();
  if (invite.expired)
    return (
      <Screen title={invite.groupName}>
        <h2>This invitation expired</h2>
        <p>Ask a group member to print another invite.</p>
      </Screen>
    );
  const session = await householdSession();
  if (!session)
    return (
      <Screen title={invite.groupName}>
        <p>Sign in to add your printer to this group.</p>
        <PasskeySignIn staysOnPage />
      </Screen>
    );
  const printers = await readJoinCandidates({ userId: session.user.id }, invite.groupId);
  return (
    <Screen title={invite.groupName}>
      {printers.length ? (
        <GroupJoinForm inviteId={inviteId} groupId={invite.groupId} groupName={invite.groupName} printers={printers} />
      ) : (
        <>
          <h2>Claim a printer first</h2>
          <p>Come back to this slip after joining your printer.</p>
        </>
      )}
    </Screen>
  );
}
