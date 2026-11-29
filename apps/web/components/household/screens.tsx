import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq, exists } from "drizzle-orm";
import type { ReactNode } from "react";
import { PrinterTile } from "@/components/printswarm/identity";
import { householdSession } from "@/lib/household/auth";
import { householdPasskey, householdUser, printerMember } from "@/db/schema";
import { database } from "@/lib/database";
import { lookupClaim, memberPrinters, uuidPattern } from "@/lib/household/store";
import { AccountControls, ClaimForm, MemberControls, PrinterNameForm } from "./passkey-controls";

function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="household-screen stack">
      <h1>{title}</h1>
      {children}
    </main>
  );
}

export async function ClaimScreen({ id, invitedPrinterId }: { id: string; invitedPrinterId?: string }) {
  const [row, session] = await Promise.all([lookupClaim(id), householdSession()]);
  if (
    !row ||
    row.period.closedAt ||
    (row.claim.invitedBy ? invitedPrinterId !== row.period.id : invitedPrinterId !== undefined)
  )
    notFound();
  const invitation = !!row.claim.invitedBy;
  if (invitation ? row.claim.redeemedBy : row.period.firstMember) {
    const owned = session && (await memberPrinters(session.user.id, row.period.id)).length > 0;
    return (
      <Screen title={invitation ? "Invitation used" : "Already claimed"}>
        {owned ? (
          <Link className="button primary" href={"/printers/" + row.period.id + "/console"}>
            Open printer
          </Link>
        ) : (
          <p>
            {invitation
              ? "Ask a member for a new invitation."
              : "This printer already belongs to a household."}
          </p>
        )}
      </Screen>
    );
  }
  if (row.claim.replacedAt || row.claim.expiresAt <= new Date())
    return (
      <Screen title="This slip has expired">
        <p>
          {invitation
            ? "Ask a member to print a fresh invitation."
            : "Use the newest claim slip from this printer."}
        </p>
      </Screen>
    );
  if (invitation && session && (await memberPrinters(session.user.id, row.period.id)).length) {
    return (
      <Screen title="You’re already a member">
        <Link className="button primary" href={`/printers/${row.period.id}/console`}>
          Open printer
        </Link>
      </Screen>
    );
  }
  return (
    <Screen title={invitation ? "Join this printer" : "Meet your printer"}>
      <div className="row">
        <PrinterTile printer={{ icon: "pip", color: "blue" }} size={40} />
        <strong>{row.period.name}</strong>
      </div>
      <ClaimForm id={id} currentName={session?.user.name} invitation={invitation} />
    </Screen>
  );
}

export async function PrinterScreen({ id, welcome = false }: { id: string; welcome?: boolean }) {
  const session = await householdSession();
  if (!session) redirect("/");
  if (!uuidPattern.test(id)) notFound();
  const [printer] = await memberPrinters(session.user.id, id);
  if (!printer) notFound();
  const members = welcome
    ? []
    : await database()
        .select({ name: householdUser.name, id: householdUser.id })
        .from(printerMember)
        .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
        .where(and(eq(printerMember.periodId, id), exists(memberPrinters(session.user.id, id))))
        .orderBy(householdUser.name);
  return welcome ? (
    <Screen title="Make this printer yours">
      <PrinterNameForm id={id} initialName={printer.name} />
    </Screen>
  ) : (
    <Screen title="Printer console">
      <div className="row">
        <PrinterTile printer={{ icon: "pip", color: "blue" }} size={40} />
        <strong>{printer.name}</strong>
      </div>
      <section className="stack">
        <h2>People at this printer</h2>
        <ul className="household-members">
          {members.map((member) => (
            <li key={member.id}>
              {member.name}
              {member.id === session.user.id ? " (you)" : ""}
            </li>
          ))}
        </ul>
        <MemberControls printerId={id} printerName={printer.name} onlyMember={members.length === 1} />
      </section>
      <Link className="text-link" href="/account">
        Account
      </Link>
    </Screen>
  );
}

export async function AccountScreen() {
  const session = await householdSession();
  if (!session) redirect("/");
  const [printers, keys] = await Promise.all([
    memberPrinters(session.user.id),
    database()
      .select({ id: householdPasskey.id })
      .from(householdPasskey)
      .where(eq(householdPasskey.userId, session.user.id)),
  ]);
  return (
    <Screen title={session.user.name}>
      <section className="stack">
        <h2>Your printers</h2>
        {printers.length ? (
          printers.map((p) => (
            <Link key={p.id} className="text-link" href={"/printers/" + p.id + "/console"}>
              {p.name}
            </Link>
          ))
        ) : (
          <p>Scan a claim slip or a member invitation to join a printer.</p>
        )}
      </section>
      <section className="stack">
        <h2>Passkeys</h2>
        <p>
          {keys.length} {keys.length === 1 ? "passkey" : "passkeys"} saved
        </p>
        <AccountControls name={session.user.name} />
      </section>
    </Screen>
  );
}
