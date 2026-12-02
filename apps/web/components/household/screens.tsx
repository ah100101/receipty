import Link from "next/link";
import { headers } from "next/headers";
import { cache, type ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { and, eq, exists } from "drizzle-orm";
import { Cable, ChevronRight, KeyRound } from "lucide-react";
import { Avatar, PrinterHero } from "./identity";
import { openAgentThread } from "@/lib/agent/threads";
import { readAiAllowance } from "@/lib/agent/usage";
import { householdSession } from "@/lib/household/session";
import { householdPasskey, householdUser, printerMember } from "@/db/schema";
import { database } from "@/lib/database";
import { fullModeEnabled, mcpEndpoint, printerHomePath, serviceOrigin } from "@/lib/environment";
import { memberGroups } from "@/lib/household/groups";
import { memberPrinters } from "@/lib/household/membership";
import { readPrinterSettings } from "@/lib/household/printer-settings";
import { lookupClaim, uuidPattern } from "@/lib/household/store";
import { listPrinterGrants } from "@/lib/print/grants";
import { listRecentPrintJobs, readPrinterStatus } from "@/lib/print/delivery";
import { readMcpConnectionRequest } from "@/lib/print/mcp-connection";
import { AgentChat } from "./agent-chat";
import { DeliveryWords, PrinterStatusWords } from "./delivery-words";
import { Disclosure } from "./disclosure";
import {
  AccountControls,
  ClaimForm,
  CopyButton,
  McpConnectionConsentForm,
  MemberControls,
  PasskeySignIn,
  PrinterConnectionList,
  ScriptTokenControls,
} from "./household-controls";
import { TitledContent, type BackLinkTarget } from "./page-frame";
import { PaperSlip } from "./paper-slip";
import { PrinterIdentityForm } from "./printer-identity-form";
import { QuietHoursForm } from "./quiet-hours-form";

type PrinterAddress = Promise<{ printerId: string }>;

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

function ClaimState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="content stack">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/**
 * The claim and member invite pages. A claim introduces the printer and makes the person its first
 * member. An invite asks them to join it. Both sign in or create a passkey in place.
 */
export async function ClaimContent({ id, invitedPrinterId }: { id: string; invitedPrinterId?: string }) {
  const [row, session] = await Promise.all([lookupClaim(id), householdSession()]);
  if (
    !row ||
    row.period.closedAt ||
    (row.claim.invitedBy ? invitedPrinterId !== row.period.id : invitedPrinterId !== undefined)
  )
    notFound();
  const invitation = !!row.claim.invitedBy;
  const printer = row.period;
  const member = !!session && (await memberPrinters(session.user.id, printer.id)).length > 0;
  const openPrinter = (
    <div>
      <Link className="button primary" href={printerHomePath(printer.id)}>
        Open printer
      </Link>
    </div>
  );
  const askForInvite = invitation
    ? "Ask someone at the printer for a fresh member invite."
    : "Use a member invite from someone at this printer.";
  if (invitation ? row.claim.redeemedBy : printer.firstMember)
    return (
      <ClaimState title={invitation ? "Invitation used" : "Already claimed"}>
        {member ? openPrinter : <p>{askForInvite}</p>}
      </ClaimState>
    );
  if (row.claim.replacedAt || row.claim.expiresAt <= new Date())
    return (
      <ClaimState title={invitation ? "This invitation expired" : "This claim slip expired"}>
        <p>{invitation ? askForInvite : "Use the newest claim slip from this printer."}</p>
      </ClaimState>
    );
  if (invitation && member) return <ClaimState title="You’re already a member">{openPrinter}</ClaimState>;
  return (
    // The primary button takes the printer's colour.
    <div className="content stack claim-content printer-accent" data-color={printer.color}>
      {invitation ? (
        <>
          <h2>Join {printer.name}?</h2>
          <p>
            {fullModeEnabled()
              ? "Members share the printer’s groups, history and shared lists. Private chats and personal lists belong to each account."
              : "Members share the printer and its print history. Agents and tokens belong to each account."}
          </p>
        </>
      ) : (
        <>
          <PrinterHero printer={printer} />
          <div className="stack compact">
            <p>
              {printer.name}{" "}
              {fullModeEnabled()
                ? "prints notes from your people, your lists and your agent."
                : "prints what your agents and scripts send."}
            </p>
            {!session && <p className="text-meta">Your phone saves a passkey, so there’s no password.</p>}
          </div>
        </>
      )}
      <ClaimForm id={id} currentName={session?.user.name} invitation={invitation} />
    </div>
  );
}

/**
 * The signed-in member's settings for the printer in the address. Home when signed out, not found for
 * anyone else. A page's header and content pass the same address, so they share one read.
 */
const memberPrinterSettings = cache(async (address: PrinterAddress) => {
  const { printerId: id } = await address;
  const session = await householdSession();
  if (!session) redirect("/");
  if (!uuidPattern.test(id)) notFound();
  const printer = await readPrinterSettings({ userId: session.user.id }, id);
  if (!printer) notFound();
  return { id, session, printer };
});

/** Where a printer's own pages lead back to: its chat in full mode, and its console otherwise. */
export async function backToPrinter(address: PrinterAddress): Promise<BackLinkTarget> {
  const { printerId } = await address;
  if (!fullModeEnabled()) return { href: `/printers/${printerId}/console`, parent: "Printer console" };
  const { printer } = await memberPrinterSettings(address);
  return { href: `/printers/${printerId}`, parent: printer.name };
}

export async function PrinterWelcomeContent({ address }: { address: PrinterAddress }) {
  const { id, session, printer } = await memberPrinterSettings(address);
  return (
    <div className="content settings-content welcome-content">
      <PrinterIdentityForm
        printerId={id}
        identity={printer}
        otherPrinterNames={await otherPrinterNames(session.user.id, id)}
        nameLabel={fullModeEnabled() ? "Printer and agent name" : "Printer name"}
        editVoice={fullModeEnabled()}
        welcome
      />
    </div>
  );
}

/** The person's agents and script tokens at a printer, as the console and Manage connections list them. */
async function printerConnections(userId: string, printerId: string) {
  const grants = await listPrinterGrants({ userId }, printerId);
  return grants.map((grant) => ({
    id: grant.id,
    displayLabel: grant.displayLabel,
    kind: grant.isMcpConnection ? ("MCP" as const) : ("Token" as const),
  }));
}

export async function PrinterConsoleContent({ address }: { address: PrinterAddress }) {
  const { id, session, printer } = await memberPrinterSettings(address);
  const [recentJobs, status, connections] = await Promise.all([
    listRecentPrintJobs({ userId: session.user.id }, id),
    readPrinterStatus(id),
    printerConnections(session.user.id, id),
  ]);
  return (
    <div className="content console-content">
      <p className="text-meta">
        <span className="console-printer">
          <span className="font-printer">{printer.name}</span> ·{" "}
        </span>
        <PrinterStatusWords status={status} />
      </p>
      <section className="console-jobs">
        <h2>Recent jobs</h2>
        {recentJobs.length ? (
          <ul>
            {recentJobs.map((job) => (
              <li className="job-row" key={job.id}>
                <span>{job.title}</span>
                <span className="text-meta">
                  <DeliveryWords delivery={job.delivery} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-meta">Your first print will appear here.</p>
        )}
      </section>
      <section className="console-connections workspace-aside">
        <h2>Connected agents</h2>
        {connections.length ? (
          <ul>
            {connections.map((connection) => (
              <li className="connection-row" key={connection.id}>
                {connection.kind === "Token" ? <KeyRound aria-hidden="true" /> : <Cable aria-hidden="true" />}
                <span>{connection.displayLabel}</span>
                <small>{connection.kind}</small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-meta">No agents connected</p>
        )}
        <Link className="manage-connections" href={`/printers/${id}/connect`}>
          Manage connections <ChevronRight aria-hidden="true" />
        </Link>
      </section>
    </div>
  );
}

/** The person's private chat with a printer's built-in agent. Full mode only. */
export async function AgentChatScreen({ address }: { address: PrinterAddress }) {
  const { printerId: id } = await address;
  const session = await householdSession();
  if (!session) redirect("/");
  if (!uuidPattern.test(id) || !fullModeEnabled()) notFound();
  const [thread, allowance] = await Promise.all([
    openAgentThread({ userId: session.user.id, name: session.user.name }, id),
    readAiAllowance(id),
  ]);
  if (!thread) notFound();
  return (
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
  );
}

/** The person's other printers, so a suggested name is not one they already use. */
async function otherPrinterNames(userId: string, exceptPrinterId: string) {
  return (await memberPrinters(userId)).filter((printer) => printer.id !== exceptPrinterId).map((printer) => printer.name);
}

export async function PrinterSettingsContent({ address }: { address: PrinterAddress }) {
  const { id, session, printer } = await memberPrinterSettings(address);
  const [names, members] = await Promise.all([
    otherPrinterNames(session.user.id, id),
    database()
      .select({ name: householdUser.name, id: householdUser.id })
      .from(printerMember)
      .innerJoin(householdUser, eq(householdUser.id, printerMember.userId))
      .where(and(eq(printerMember.periodId, id), exists(memberPrinters(session.user.id, id))))
      .orderBy(householdUser.name),
  ]);
  return (
    <div className="content settings-content">
      <PrinterIdentityForm
        printerId={id}
        identity={printer}
        otherPrinterNames={names}
        nameLabel={fullModeEnabled() ? "Printer and agent name" : "Printer name"}
        editVoice={fullModeEnabled()}
      />
      <div className="printer-preferences workspace-aside">
        <QuietHoursForm printerId={id} quietHours={printer.quietHours} />
        <Disclosure
          title={
            <>
              People at this printer <small>{members.length}</small>
            </>
          }
        >
          {members.map((member) => (
            <div className="row" key={member.id}>
              <Avatar color={printer.color} name={member.name} />
              {member.name}
              {member.id === session.user.id ? " (you)" : ""}
            </div>
          ))}
          <MemberControls
            printerId={id}
            printerName={printer.name}
            onlyMember={members.length === 1}
            invitePreview={
              <PaperSlip
                printer={printer}
                document={{
                  version: 1,
                  theme: "message",
                  // The words claim-paper.ts prints. The sample code opens the start page.
                  elements: [
                    { type: "heading", text: "Share this printer" },
                    { type: "qr", href: serviceOrigin(), label: "Scan with your phone to join." },
                  ],
                }}
              />
            }
          />
        </Disclosure>
      </div>
    </div>
  );
}

export async function ConnectContent({ address }: { address: PrinterAddress }) {
  const { printerId: id } = await address;
  const session = await householdSession();
  if (!session) redirect("/");
  if (!uuidPattern.test(id)) notFound();
  const [printer] = await memberPrinters(session.user.id, id);
  if (!printer) notFound();
  const connections = await printerConnections(session.user.id, id);
  const addCommand = `claude mcp add --transport http receipty ${mcpEndpoint()}`;
  const exampleRequest = [
    `curl -X POST ${serviceOrigin()}/api/v1/print-jobs \\`,
    '  -H "Authorization: Bearer $RECEIPTY_TOKEN" \\',
    '  -H "Idempotency-Key: $(uuidgen)" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '{"version":1,"theme":"message","elements":[{"type":"text","text":"Hello from a script"}]}'`,
  ].join("\n");
  return (
    <div className="content detail-content connection-settings">
      <section className="stack">
        <h2>Connect with MCP</h2>
        <code>{addCommand}</code>
        <div className="actions">
          <CopyButton value={addCommand} />
        </div>
      </section>
      <section className="stack">
        <h2>Connections</h2>
        {connections.length ? (
          <PrinterConnectionList printerName={printer.name} connections={connections} />
        ) : (
          <p>No agents connected.</p>
        )}
      </section>
      <ScriptTokenControls
        printerId={id}
        howToPrint={
          <div className="stack compact">
            <pre className="script-token">{exampleRequest}</pre>
            <p className="text-meta">
              Reuse the same Idempotency-Key when you retry a request, and it returns the first job instead of
              printing twice.
            </p>
            <a className="text-link" href="/api/v1/print-document-schema">
              Document format (JSON Schema)
            </a>
          </div>
        }
      />
    </div>
  );
}

/** Where an agent's sign-in request lands when the browser has no session. Signing in carries the request on. */
export function ConnectSignInContent() {
  return (
    <div className="content stack">
      <p>An agent wants to print for you. Sign in, then choose which printer it may use.</p>
      <PasskeySignIn />
    </div>
  );
}

export async function McpConnectionConsentScreen({ signedOAuthQuery }: { signedOAuthQuery: string }) {
  const session = await householdSession();
  if (!session) redirect("/connect/sign-in?" + signedOAuthQuery);
  const request = await readMcpConnectionRequest(signedOAuthQuery, await headers());
  if (!request)
    return (
      <TitledContent title="This request has expired">
        <p>Start the connection again from your agent.</p>
      </TitledContent>
    );
  const printers = await memberPrinters(session.user.id);
  if (!printers.length)
    return (
      <TitledContent title="No printer to connect">
        <p>Scan a claim slip or a member invitation to join a printer, then connect your agent again.</p>
      </TitledContent>
    );
  return (
    <TitledContent title={"Connect " + request.clientName}>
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
    </TitledContent>
  );
}

export async function AccountContent() {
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
    <div className="content stack">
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
    </div>
  );
}
