import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { and, eq, exists } from "drizzle-orm";
import type { ReactNode } from "react";
import { PrinterTile } from "@/components/printswarm/identity";
import { openAgentThread } from "@/lib/agent/threads";
import { readAiAllowance } from "@/lib/agent/usage";
import { householdSession } from "@/lib/household/session";
import { householdPasskey, householdUser, printerMember } from "@/db/schema";
import { database } from "@/lib/database";
import { fullModeEnabled, mcpEndpoint, serviceOrigin } from "@/lib/environment";
import { memberGroups } from "@/lib/household/groups";
import { memberPrinters } from "@/lib/household/membership";
import { clockTimeLabel, quietAt, timeZoneLabel } from "@/lib/household/printer-identity";
import { readPrinterSettings } from "@/lib/household/printer-settings";
import { lookupClaim, uuidPattern } from "@/lib/household/store";
import { listPrinterGrants } from "@/lib/print/grants";
import { printJobStateLabels } from "@/lib/print/job-state-labels";
import { listRecentPrintJobs } from "@/lib/print/jobs";
import { readMcpConnectionRequest } from "@/lib/print/mcp-connection";
import { AgentChat } from "./agent-chat";
import {
  AccountControls,
  ClaimForm,
  McpConnectionConsentForm,
  McpConnectionList,
  MemberControls,
  PasskeySignIn,
  ScriptTokenControls,
} from "./household-controls";
import { PrinterIdentityForm } from "./printer-identity-form";
import { QuietHoursForm } from "./quiet-hours-form";

export function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="household-screen stack">
      <h1>{title}</h1>
      {children}
    </main>
  );
}

/** Shown while a screen reads the session and its data. */
export function ScreenLoading() {
  return (
    <main className="household-screen stack" aria-busy="true">
      <p className="text-meta">Loading…</p>
    </main>
  );
}

/** "55 min" or "3 h 20 min" from now. */
export function timeUntil(moment: Date) {
  const minutes = Math.max(1, Math.ceil((moment.getTime() - Date.now()) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h` + (minutes % 60 ? ` ${minutes % 60} min` : "");
}

export function timeAgo(moment: Date) {
  const minutes = Math.floor((Date.now() - moment.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (60 * 24))} d ago`;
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
        <PrinterTile printer={row.period} size={40} />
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
  const printer = await readPrinterSettings({ userId: session.user.id }, id);
  if (!printer) notFound();
  if (welcome)
    return (
      <Screen title="Make this printer yours">
        <PrinterIdentityForm
          printerId={id}
          identity={printer}
          otherPrinterNames={await otherPrinterNames(session.user.id, id)}
          nameLabel={fullModeEnabled() ? "Printer and agent name" : "Printer name"}
          editVoice={fullModeEnabled()}
          submitLabel="Continue"
          continueTo={`/printers/${id}/console`}
        />
      </Screen>
    );
  const quietNow = printer.quietHours !== null && quietAt(printer.quietHours, new Date());
  const [members, recentJobs] = await Promise.all([
    database()
      .select({ name: householdUser.name, id: householdUser.id })
      .from(printerMember)
      .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
      .where(and(eq(printerMember.periodId, id), exists(memberPrinters(session.user.id, id))))
      .orderBy(householdUser.name),
    listRecentPrintJobs({ userId: session.user.id }, id),
  ]);
  return (
    <Screen title="Printer console">
      <div className="row">
        <PrinterTile printer={printer} size={40} />
        <strong>{printer.name}</strong>
      </div>
      {printer.quietHours && (
        <p className="text-meta">
          {quietNow ? "Quiet now. Slips wait until " : "Quiet hours start at "}
          {clockTimeLabel(quietNow ? printer.quietHours.end : printer.quietHours.start)},{" "}
          {timeZoneLabel(printer.quietHours.timeZone)}.
        </p>
      )}
      <Link className="text-link" href={`/printers/${id}/settings`}>
        Printer settings
      </Link>
      {fullModeEnabled() && (
        <>
          <Link className="text-link" href={`/printers/${id}/camera`}>
            Camera
          </Link>
          <Link className="text-link" href={`/printers/${id}/booth`}>
            Photo Booth
          </Link>
        </>
      )}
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
      <section className="stack">
        <h2>Recent prints</h2>
        {recentJobs.length ? (
          <ul className="household-members">
            {recentJobs.map((job) => (
              <li key={job.id}>
                {printJobStateLabels[job.state]}
                <span className="text-meta">
                  {" "}
                  · {job.connectionLabel ?? "Printswarm"}
                  {job.submittedByName ? ` · ${job.submittedByName}` : ""} ·{" "}
                  <time dateTime={job.createdAt.toISOString()}>{timeAgo(job.createdAt)}</time>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>Nothing has printed yet.</p>
        )}
        <Link className="text-link" href={`/printers/${id}/connect`}>
          Connect an agent or a script
        </Link>
      </section>
      <section className="stack">
        {fullModeEnabled() && (
          <Link className="text-link" href={`/printers/${id}`}>
            Chat with {printer.name}
          </Link>
        )}
      </section>
      <Link className="text-link" href="/account">
        Account
      </Link>
    </Screen>
  );
}

/** The person's private chat with a printer's built-in agent. Full mode only. */
export async function AgentChatScreen({ id }: { id: string }) {
  const session = await householdSession();
  if (!session) redirect("/");
  if (!uuidPattern.test(id) || !fullModeEnabled()) notFound();
  const [thread, allowance] = await Promise.all([
    openAgentThread({ userId: session.user.id, name: session.user.name }, id),
    readAiAllowance(id),
  ]);
  if (!thread) notFound();
  return (
    <div className="live-workspace workspace">
      <div className="main-column">
        <AgentChat
          printerId={id}
          printer={thread.printer}
          eveSessionId={thread.eveSessionId}
          allowance={{
            allowanceUsd: allowance.allowanceUsd,
            spentUsd: allowance.spentUsd,
            renewsAt: allowance.renewsAt.toISOString(),
            exhausted: allowance.exhausted,
          }}
        />
      </div>
    </div>
  );
}

/** The person's other printers, so a suggested name is not one they already use. */
async function otherPrinterNames(userId: string, exceptPrinterId: string) {
  return (await memberPrinters(userId)).filter((printer) => printer.id !== exceptPrinterId).map((printer) => printer.name);
}

export async function PrinterSettingsScreen({ id }: { id: string }) {
  const session = await householdSession();
  if (!session) redirect("/");
  if (!uuidPattern.test(id)) notFound();
  const printer = await readPrinterSettings({ userId: session.user.id }, id);
  if (!printer) notFound();
  return (
    <Screen title="Printer settings">
      <PrinterIdentityForm
        printerId={id}
        identity={printer}
        otherPrinterNames={await otherPrinterNames(session.user.id, id)}
        nameLabel={fullModeEnabled() ? "Printer and agent name" : "Printer name"}
        editVoice={fullModeEnabled()}
        submitLabel="Save changes"
      />
      <QuietHoursForm printerId={id} quietHours={printer.quietHours} />
      <Link className="text-link" href={`/printers/${id}/console`}>
        Printer console
      </Link>
    </Screen>
  );
}

export async function ConnectScreen({ id }: { id: string }) {
  const session = await householdSession();
  if (!session) redirect("/");
  if (!uuidPattern.test(id)) notFound();
  const [printer] = await memberPrinters(session.user.id, id);
  if (!printer) notFound();
  const grants = (await listPrinterGrants({ userId: session.user.id }, id)).map((grant) => ({
    id: grant.id,
    displayLabel: grant.displayLabel,
    createdDescription: timeAgo(grant.createdAt),
    isMcpConnection: grant.isMcpConnection,
  }));
  const connections = grants.filter((grant) => grant.isMcpConnection);
  const exampleRequest = [
    `curl -X POST ${serviceOrigin()}/api/v1/print-jobs \\`,
    '  -H "Authorization: Bearer $PRINTSWARM_TOKEN" \\',
    '  -H "Idempotency-Key: $(uuidgen)" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '{"version":1,"theme":"message","elements":[{"type":"text","text":"Hello from a script"}]}'`,
  ].join("\n");
  return (
    <Screen title="Connect">
      <p>
        Your own agent or a script can print on <strong>{printer.name}</strong> as you. Each one stops working when
        you disconnect it or leave this printer.
      </p>
      <section className="stack">
        <h2>Your agent</h2>
        <p>
          Add this address as an MCP server in your agent. It asks you to sign in here and choose a printer.
        </p>
        <pre className="script-token">{mcpEndpoint()}</pre>
        {connections.length > 0 && <McpConnectionList connections={connections} />}
      </section>
      <section className="stack">
        <h2>Your scripts</h2>
        <ScriptTokenControls printerId={id} tokens={grants.filter((grant) => !grant.isMcpConnection)} />
      </section>
      <section className="stack">
        <h2>Print with a token</h2>
        <pre className="script-token">{exampleRequest}</pre>
        <p className="text-meta">
          Reuse the same Idempotency-Key when you retry a request, and it returns the first job instead of printing
          twice.
        </p>
        <a className="text-link" href="/api/v1/print-document-schema">
          Document format (JSON Schema)
        </a>
      </section>
      <Link className="text-link" href={`/printers/${id}/console`}>
        Printer console
      </Link>
    </Screen>
  );
}

/** Where an agent's sign-in request lands when the browser has no session. Signing in carries the request on. */
export function ConnectSignInScreen() {
  return (
    <Screen title="Sign in to connect">
      <p>An agent wants to print for you. Sign in, then choose which printer it may use.</p>
      <PasskeySignIn />
    </Screen>
  );
}

export async function McpConnectionConsentScreen({ signedOAuthQuery }: { signedOAuthQuery: string }) {
  const session = await householdSession();
  if (!session) redirect("/connect/sign-in?" + signedOAuthQuery);
  const request = await readMcpConnectionRequest(signedOAuthQuery, await headers());
  if (!request)
    return (
      <Screen title="This request has expired">
        <p>Start the connection again from your agent.</p>
      </Screen>
    );
  const printers = await memberPrinters(session.user.id);
  if (!printers.length)
    return (
      <Screen title="No printer to connect">
        <p>Scan a claim slip or a member invitation to join a printer, then connect your agent again.</p>
      </Screen>
    );
  return (
    <Screen title={"Connect " + request.clientName}>
      <p className="text-meta">
        The app chose that name itself.
        {request.clientIdHost && ` It is identified by ${request.clientIdHost}.`} After you decide, your browser
        returns to {request.redirectDestination ?? "an app on this device"}.
      </p>
      <McpConnectionConsentForm
        signedOAuthQuery={signedOAuthQuery}
        clientName={request.clientName}
        printers={printers}
      />
    </Screen>
  );
}

export async function AccountScreen() {
  const session = await householdSession();
  if (!session) redirect("/");
  const [printers, groups, keys] = await Promise.all([
    memberPrinters(session.user.id),
    fullModeEnabled() ? memberGroups(session.user.id) : [],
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
      {fullModeEnabled() && (
        <section className="stack">
          <h2>Your groups</h2>
          {groups.map((group) => (
            <Link key={group.id} className="text-link" href={"/groups/" + group.id}>
              {group.name}
            </Link>
          ))}
          {printers.length > 0 && (
            <Link className="text-link" href="/groups/new">
              Create or join a group
            </Link>
          )}
        </section>
      )}
      {fullModeEnabled() && (
        <section className="stack">
          <h2>To-do</h2>
          <Link className="text-link" href="/todo">
            Your lists
          </Link>
        </section>
      )}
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
