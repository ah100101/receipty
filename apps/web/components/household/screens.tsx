import Link from "next/link";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { Cable, ChevronRight, KeyRound } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { ClockTime } from "./clock-time";
import { Avatar, PrinterHero, PrinterName, PrinterTile } from "./identity";
import { householdSession, isSessionFreshForPasskey, signInUrl } from "@/lib/household/session";
import { fullModeEnabled, mcpEndpoint, printerHomePath, pushNotificationKeys, serviceOrigin } from "@/lib/environment";
import { NotificationsSetting } from "./notifications-setting";
import { cachedMemberPrinter, cachedMemberPrinters } from "@/lib/cached-reads";
import { listPrinterMembers } from "@/lib/household/membership";
import { readPrinterSettings } from "@/lib/household/printer-settings";
import { listOwnPasskeys } from "@/lib/household/profile";
import { listOwnPushSubscriptionHashes } from "@/lib/household/push-notifications";
import { memberInviteSlipDocument } from "@/lib/household/claim-paper";
import { lookupClaim } from "@/lib/household/store";
import { findActiveMcpClientPrinter, listPrinterGrants } from "@/lib/print/grants";
import { listRecentPrintJobs, readPrinterConsoleStatus } from "@/lib/print/delivery";
import { hasValidSignedOAuthQuery, readMcpConnectionRequest } from "@/lib/print/mcp-connection";
import { DeliveryWords, PrinterStatusWords } from "./delivery-words";
import { Disclosure } from "./disclosure";
import {
  AddPasskeyButton,
  ClaimForm,
  ConsoleRefresher,
  CopyButton,
  McpConnectionConsentForm,
  McpConnectionDenyForm,
  MemberControls,
  PasskeySignIn,
  PrinterConnectionList,
  ProfileForm,
  ScriptTokenControls,
  SignOutButton,
} from "./household-controls";
import { TitledContent } from "./page-frame";
import { signedInPrinterAddress, type PrinterAddress } from "./printer-address";
import { PaperSlip } from "./paper-slip";
import { PrinterIdentityForm } from "./printer-identity-form";
import { QuietHoursForm } from "./quiet-hours-form";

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
  const member = !!session && Boolean(await cachedMemberPrinter(session.user.id, printer.id));
  const openPrinter = (
    <Link className={buttonVariants({ variant: "outline" })} href={printerHomePath(printer.id)}>
      Open printer
    </Link>
  );
  const whatMembersShare = fullModeEnabled()
    ? "Members share the printer’s groups, history, and shared notes and lists. Private chats, personal notes, and personal lists belong to each account."
    : "Members share the printer and its print history. Agents and tokens belong to each account.";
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
      <ClaimState title={invitation ? "This invitation expired" : "This claim receipt expired"}>
        <p>{invitation ? askForInvite : "Use the newest claim receipt from this printer."}</p>
      </ClaimState>
    );
  if (invitation && member)
    return (
      <ClaimState title="You’re already a member">
        <p>{whatMembersShare}</p>
        {openPrinter}
      </ClaimState>
    );
  return (
    // The primary button takes the printer's color.
    <div className="content stack claim-content printer-accent" data-color={printer.color}>
      {invitation ? (
        <>
          <h2>
            Join <PrinterName name={printer.name} />?
          </h2>
          <p>{whatMembersShare}</p>
        </>
      ) : (
        <>
          <PrinterHero printer={printer} />
          <div className="stack compact">
            <p>
              <PrinterName name={printer.name} />{" "}
              {fullModeEnabled()
                ? "prints notes from your people, your lists and your personal paper agent."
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

/** The signed-in member's settings for the printer in the address. Sign-in when signed out, not found for anyone else. */
async function memberPrinterSettings(address: PrinterAddress, section = "") {
  const { id, session } = await signedInPrinterAddress(address, section);
  const printer = await readPrinterSettings({ userId: session.user.id }, id);
  if (!printer) notFound();
  return { id, session, printer };
}

export async function PrinterWelcomeContent({ address }: { address: PrinterAddress }) {
  const { id, session } = await signedInPrinterAddress(address, "/welcome");
  const [{ printer }, names] = await Promise.all([
    memberPrinterSettings(address, "/welcome"),
    otherPrinterNames(session.user.id, id),
  ]);
  return (
    <div className="content welcome-content">
      <PrinterIdentityForm
        printerId={id}
        identity={printer}
        otherPrinterNames={names}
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
  const { id, session, printer } = await memberPrinterSettings(address, "/console");
  const [recentJobs, consoleStatus, connections] = await Promise.all([
    listRecentPrintJobs({ userId: session.user.id }, id),
    readPrinterConsoleStatus({ userId: session.user.id }, id),
    printerConnections(session.user.id, id),
  ]);
  if (!consoleStatus) notFound();
  const unsettled = recentJobs.some((job) => job.delivery.state === "waiting" || job.delivery.state === "offline");
  return (
    <div className="content console-content">
      <ConsoleRefresher unsettled={unsettled} />
      <p className="text-meta">
        <PrinterName name={printer.name} /> · <PrinterStatusWords status={consoleStatus.status} />
        {consoleStatus.firmware && (
          <>
            {" · "}
            {consoleStatus.firmware.queuedVersion
              ? `${consoleStatus.firmware.queuedVersion} queued`
              : consoleStatus.firmware.version}
          </>
        )}
      </p>
      <section className="console-jobs">
        <h2>Recent receipts</h2>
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

/** The person's other printers, so a suggested name is not one they already use. */
async function otherPrinterNames(userId: string, exceptPrinterId: string) {
  return (await cachedMemberPrinters(userId)).filter((printer) => printer.id !== exceptPrinterId).map((printer) => printer.name);
}

export async function PrinterSettingsContent({ address }: { address: PrinterAddress }) {
  const { id, session } = await signedInPrinterAddress(address, "/settings");
  const [{ printer }, names, members] = await Promise.all([
    memberPrinterSettings(address, "/settings"),
    otherPrinterNames(session.user.id, id),
    listPrinterMembers({ userId: session.user.id }, id),
  ]);
  if (!members) notFound();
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
              <Avatar color={printer.color} name={member.name} photoMediaId={member.photoMediaId} />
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
                document={memberInviteSlipDocument(printer, serviceOrigin(), fullModeEnabled())}
              />
            }
          />
        </Disclosure>
      </div>
    </div>
  );
}

export async function ConnectContent({ address }: { address: PrinterAddress }) {
  const { id, session } = await signedInPrinterAddress(address, "/connect");
  const [printer, connections] = await Promise.all([cachedMemberPrinter(session.user.id, id), printerConnections(session.user.id, id)]);
  if (!printer) notFound();
  const endpoint = mcpEndpoint();
  const addCommand = `claude mcp add --transport http receipty ${endpoint}`;
  const exampleRequest = [
    "key=$(uuidgen)",
    `curl -X POST ${serviceOrigin()}/api/v1/print-jobs \\`,
    '  -H "Authorization: Bearer $RECEIPTY_TOKEN" \\',
    '  -H "Idempotency-Key: $key" \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '{"version":1,"theme":"message","elements":[{"type":"text","text":"Hello from a script"}]}'`,
  ].join("\n");
  return (
    <div className="content detail-content connection-settings">
      <p className="row connection-printer">
        <PrinterTile printer={printer} size={24} />
        <PrinterName name={printer.name} />
      </p>
      <section className="stack">
        <h2>Connect with MCP</h2>
        <p className="text-meta">Choose which printer an agent uses when you authorize it.</p>
        <code translate="no">{addCommand}</code>
        <div className="actions">
          <CopyButton value={addCommand} />
        </div>
        <div className="stack compact">
          <span className="text-meta">MCP server URL</span>
          <code translate="no">{endpoint}</code>
          <div className="actions">
            <CopyButton value={endpoint} />
          </div>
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
            <p className="text-meta">
              Script tokens created here print only on <PrinterName name={printer.name} />.
            </p>
            <pre className="script-token" translate="no">
              {exampleRequest}
            </pre>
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
export async function ConnectSignInContent({ signedOAuthQuery }: { signedOAuthQuery: string }) {
  const [validQuery, session] = await Promise.all([hasValidSignedOAuthQuery(signedOAuthQuery), householdSession()]);
  if (!validQuery)
    return (
      <div className="content stack">
        <p>This connection request has expired. Start again from your agent.</p>
      </div>
    );
  if (session) redirect("/connect/consent?" + signedOAuthQuery);
  return (
    <div className="content stack">
      <p>An agent wants to print for you. Sign in, then choose which printer it may use.</p>
      <PasskeySignIn oauthContinuation />
    </div>
  );
}

export async function McpConnectionConsentScreen({ signedOAuthQuery }: { signedOAuthQuery: string }) {
  const session = await householdSession();
  if (!session) redirect("/connect/sign-in?" + signedOAuthQuery);
  const [request, printers] = await Promise.all([
    readMcpConnectionRequest(signedOAuthQuery, await headers()),
    cachedMemberPrinters(session.user.id),
  ]);
  if (!request)
    return (
      <TitledContent title="This request has expired">
        <p>Start the connection again from your agent.</p>
      </TitledContent>
    );
  if (!printers.length)
    return (
      <TitledContent title="No printer to connect">
        <p>
          Scan a claim receipt or a member invitation to join a printer, then connect your agent again. Deny tells{" "}
          {request.clientName} to stop waiting.
        </p>
        <McpConnectionDenyForm signedOAuthQuery={signedOAuthQuery} clientName={request.clientName} />
      </TitledContent>
    );
  const activePrinter = await findActiveMcpClientPrinter({ userId: session.user.id }, request.oauthClientId);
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
        currentPrinterId={activePrinter?.id ?? null}
      />
    </TitledContent>
  );
}

export async function AccountContent() {
  const session = await householdSession();
  if (!session) redirect(signInUrl("/account"));
  const pushKeys = fullModeEnabled() ? pushNotificationKeys() : null;
  const sessionFreshForPasskey = isSessionFreshForPasskey(session.session.createdAt);
  const [printers, passkeys, registeredEndpointHashes] = await Promise.all([
    cachedMemberPrinters(session.user.id),
    listOwnPasskeys({ userId: session.user.id }),
    pushKeys ? listOwnPushSubscriptionHashes(session.user.id) : Promise.resolve([]),
  ]);
  return (
    <div className="content account-content">
      <ProfileForm
        name={session.user.name}
        photoMediaId={session.user.image ?? null}
        color={printers[0]?.color}
        photosAllowed={fullModeEnabled()}
      />
      <div className="workspace-aside settings-sections">
        <section className="account-section">
          <h2>Passkeys</h2>
          {passkeys.map((passkey) => (
            <div key={passkey.id} className="row">
              <KeyRound size={18} aria-hidden="true" />
              <span>
                Passkey added <ClockTime instant={passkey.createdAt} form="feed" />
              </span>
            </div>
          ))}
          <AddPasskeyButton name={session.user.name} sessionFresh={sessionFreshForPasskey} />
        </section>
        {pushKeys && (
          <section className="account-section">
            <h2>Notifications</h2>
            <NotificationsSetting publicKey={pushKeys.publicKey} registeredEndpointHashes={registeredEndpointHashes} />
          </section>
        )}
        <section className="account-section">
          <h2>Your printers</h2>
          {printers.map((printer) => (
            <Link key={printer.id} className="settings-link" href={`/printers/${printer.id}/settings`}>
              <PrinterTile printer={printer} />
              <PrinterName name={printer.name} />
              <ChevronRight aria-hidden="true" />
            </Link>
          ))}
          {!printers.length && <p>Scan a claim receipt or a member invitation to join a printer.</p>}
        </section>
      </div>
      <div className="account-exit">
        <SignOutButton />
      </div>
    </div>
  );
}
