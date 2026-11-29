"use client";
import { useRef, useState, useTransition } from "react";
import { createAuthClient } from "better-auth/client";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { useRouter } from "next/navigation";
import { KeyRound, LogOut, Plus, Printer } from "lucide-react";
import { Choice, Confirm } from "@/components/printswarm/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  confirmClaim,
  leavePrinter,
  prepareSignup,
  printMemberInvite,
  renamePrinter,
  signInDestination,
} from "@/lib/household/actions";
import {
  approveMcpConnectionAction,
  createScriptTokenAction,
  declineMcpConnectionAction,
  revokePrinterGrantAction,
  type McpConnectionDecision,
} from "@/lib/print/actions";

// oauthProviderClient carries an agent's signed sign-in request through the passkey sign-in on /connect/sign-in.
const auth = createAuthClient({ plugins: [passkeyClient(), oauthProviderClient()] });

function useOperation() {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  function run(action: () => Promise<void>) {
    setError("");
    start(async () => {
      try {
        await action();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Please try again.");
      }
    });
  }
  return {
    pending,
    run,
    feedback: error && (
      <p className="text-meta" role="alert">
        {error}
      </p>
    ),
  };
}

function check(result: { error?: { message?: string; code?: string } | null }) {
  if (!result.error) return;
  if (result.error.code?.includes("CANCEL") || result.error.code === "ERROR_CEREMONY_ABORTED")
    throw new Error("Passkey prompt closed. You can try again.");
  throw new Error(result.error.message || "The passkey could not be verified. Try again.");
}

export function PasskeySignIn() {
  const { pending, run, feedback } = useOperation();
  const router = useRouter();
  return (
    <div>
      <Button
        disabled={pending}
        onClick={() =>
          run(async () => {
            check(await auth.signIn.passkey());
            // When an agent's sign-in request is in the address, Better Auth is already sending the browser on to it.
            if (new URLSearchParams(window.location.search).has("sig")) return;
            router.replace(await signInDestination());
          })
        }
      >
        <KeyRound aria-hidden />
        Sign in with a passkey
      </Button>
      {feedback}
    </div>
  );
}

export function ClaimForm({
  id,
  currentName,
  invitation,
}: {
  id: string;
  currentName?: string;
  invitation: boolean;
}) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [name, setName] = useState("");
  const [existing, setExisting] = useState(false);
  const [authenticated, setAuthenticated] = useState(!!currentName);
  const verb = invitation ? "join" : "claim";
  let buttonLabel = existing ? "Sign in and " + verb : "Create passkey and " + verb;
  if (authenticated) {
    buttonLabel = currentName
      ? (invitation ? "Join as " : "Claim as ") + currentName
      : invitation
        ? "Finish joining"
        : "Finish claim";
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const code = location.hash.slice(1);
          if (!/^[\w-]{43}$/.test(code)) throw new Error("Scan the complete QR code on your slip.");
          if (!authenticated) {
            if (existing) check(await auth.signIn.passkey());
            else {
              if (!(await prepareSignup(id, code, name))) throw new Error("This slip is unavailable.");
              check(await auth.passkey.addPasskey({ context: "claim", createSession: true }));
            }
            setAuthenticated(true);
          }
          const printer = await confirmClaim(id, code);
          if (!printer) throw new Error("This slip can no longer be used.");
          router.replace("/printers/" + printer + (invitation ? "/console" : "/welcome"));
        });
      }}
    >
      {!authenticated && !existing && (
        <label className="field">
          Display name
          <Input
            name="name"
            autoComplete="nickname"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            required
          />
        </label>
      )}
      <Button disabled={pending || (!authenticated && !existing && !name.trim())} type="submit">
        <KeyRound aria-hidden />
        {buttonLabel}
      </Button>
      {!authenticated && (
        <Button variant="link" type="button" disabled={pending} onClick={() => setExisting(!existing)}>
          {existing ? "Create an account" : "Use an existing account"}
        </Button>
      )}
      {feedback}
    </form>
  );
}

export function MemberControls({
  printerId,
  printerName,
  onlyMember,
}: {
  printerId: string;
  printerName: string;
  onlyMember: boolean;
}) {
  const { pending, run, feedback } = useOperation();
  const requestId = useRef<string | null>(null);
  const [queued, setQueued] = useState(false);
  return (
    <div className="stack">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          run(async () => {
            setQueued(false);
            requestId.current ??= crypto.randomUUID();
            if (!(await printMemberInvite(printerId, requestId.current)))
              throw new Error("Could not issue this invitation.");
            requestId.current = null;
            setQueued(true);
          })
        }
      >
        <Printer aria-hidden />
        Print invitation
      </Button>
      {queued && (
        <p className="text-meta" role="status">
          Invitation queued. The printed code is valid for 30 minutes.
        </p>
      )}
      <div>
        <Confirm
          trigger="Leave printer"
          title={`Leave ${printerName}?`}
          description={
            onlyMember
              ? "You’re the only member. Leaving removes your access and cancels your unused invitations."
              : "You’ll lose access to this printer. Other members keep theirs."
          }
          confirm="Leave printer"
          onConfirm={() =>
            run(async () => {
              if (!(await leavePrinter(printerId)))
                throw new Error("You no longer have access to this printer.");
              window.location.replace("/account");
            })
          }
        />
      </div>
      {feedback}
    </div>
  );
}

export function AccountControls({ name }: { name: string }) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [added, setAdded] = useState(false);
  return (
    <div className="stack">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          run(async () => {
            setAdded(false);
            check(await auth.passkey.addPasskey({ name }));
            setAdded(true);
            router.refresh();
          })
        }
      >
        <Plus aria-hidden />
        Add a passkey
      </Button>
      {added && <p role="status">Passkey added.</p>}
      <Button
        variant="ghost"
        disabled={pending}
        onClick={() =>
          run(async () => {
            check(await auth.signOut());
            window.location.replace("/");
          })
        }
      >
        <LogOut aria-hidden />
        Sign out
      </Button>
      {feedback}
    </div>
  );
}

export function PrinterNameForm({ id, initialName }: { id: string; initialName: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const { pending, run, feedback } = useOperation();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          if (!(await renamePrinter(id, name))) throw new Error("Could not save this printer name.");
          router.replace("/printers/" + id + "/console");
        });
      }}
    >
      <label className="field">
        Printer name
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={48} required />
      </label>
      <Button type="submit" disabled={pending || !name.trim()}>
        Continue
      </Button>
      {feedback}
    </form>
  );
}

export function ScriptTokenControls({
  printerId,
  tokens,
}: {
  printerId: string;
  tokens: { id: string; displayLabel: string; createdDescription: string }[];
}) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [label, setLabel] = useState("");
  const [newToken, setNewToken] = useState<string | null>(null);
  return (
    <div className="stack">
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          run(async () => {
            setNewToken(null);
            const result = await createScriptTokenAction(printerId, label);
            if (result.outcome === "refused") throw new Error(result.reason);
            setNewToken(result.scriptToken);
            setLabel("");
            router.refresh();
          });
        }}
      >
        <label className="field">
          Token name
          <Input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Kitchen laptop"
            maxLength={60}
            required
          />
        </label>
        <Button type="submit" disabled={pending || !label.trim()}>
          <Plus aria-hidden />
          Create token
        </Button>
      </form>
      {newToken && (
        <div className="stack compact" role="status">
          <p>Copy this token now. It is shown once.</p>
          <pre className="script-token">{newToken}</pre>
        </div>
      )}
      {feedback}
      {tokens.length > 0 && (
        <ul className="household-members">
          {tokens.map((token) => (
            <li key={token.id} className="row between">
              <span>
                {token.displayLabel} <span className="text-meta">· created {token.createdDescription}</span>
              </span>
              <Confirm
                trigger="Revoke"
                triggerLabel={"Revoke " + token.displayLabel}
                title={`Revoke ${token.displayLabel}?`}
                description="Scripts using this token stop printing at once. This cannot be undone."
                confirm="Revoke token"
                onConfirm={() =>
                  run(async () => {
                    if (!(await revokePrinterGrantAction(token.id))) throw new Error("This token is already revoked.");
                    router.refresh();
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function McpConnectionConsentForm({
  signedOAuthQuery,
  clientName,
  printers,
}: {
  signedOAuthQuery: string;
  clientName: string;
  printers: { id: string; name: string }[];
}) {
  const { pending, run, feedback } = useOperation();
  const [printerId, setPrinterId] = useState(printers[0].id);
  const printer = printers.find((candidate) => candidate.id === printerId)!;
  function decide(decision: () => Promise<McpConnectionDecision>) {
    run(async () => {
      const result = await decision();
      if (result.outcome === "refused") throw new Error(result.reason);
      // Better Auth hands the browser back to the client with the decision.
      window.location.assign(result.continueAt);
    });
  }
  return (
    <div className="stack">
      <Choice label="Printer" value={printerId} onChange={setPrinterId}>
        {printers.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.name}
          </option>
        ))}
      </Choice>
      <p>
        {clientName} can preview slips, print and read the status of its own prints at <strong>{printer.name}</strong>.
      </p>
      <div className="actions">
        <Button disabled={pending} onClick={() => decide(() => approveMcpConnectionAction(signedOAuthQuery, printerId))}>
          Allow access
        </Button>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => decide(() => declineMcpConnectionAction(signedOAuthQuery))}
        >
          Deny
        </Button>
      </div>
      {feedback}
    </div>
  );
}

export function McpConnectionList({
  connections,
}: {
  connections: { id: string; displayLabel: string; createdDescription: string }[];
}) {
  const router = useRouter();
  const { run, feedback } = useOperation();
  return (
    <div className="stack">
      {feedback}
      <ul className="household-members">
        {connections.map((connection) => (
          <li key={connection.id} className="row between">
            <span>
              {connection.displayLabel}{" "}
              <span className="text-meta">· connected {connection.createdDescription}</span>
            </span>
            <Confirm
              trigger="Disconnect"
              triggerLabel={"Disconnect " + connection.displayLabel}
              title={`Disconnect ${connection.displayLabel}?`}
              description="It stops printing at once. To use it again, connect it again and choose a printer."
              confirm="Disconnect"
              onConfirm={() =>
                run(async () => {
                  if (!(await revokePrinterGrantAction(connection.id)))
                    throw new Error("This connection is already disconnected.");
                  router.refresh();
                })
              }
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
