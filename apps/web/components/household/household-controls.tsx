"use client";
import { startTransition, useEffect, useRef, useState, type ReactNode } from "react";
import { createAuthClient } from "better-auth/client";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { useRouter } from "next/navigation";
import { Copy, KeyRound, LogOut, Plus, Printer } from "lucide-react";
import { Choice, Confirm, StatusLine } from "./common";
import { Disclosure } from "./disclosure";
import { Avatar, PrinterName } from "./identity";
import { useOperation } from "./use-operation";
import { uploadPhoto } from "./photo-file";
import { PhotoPicker } from "./photo-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  confirmClaim,
  leavePrinter,
  openStartPage,
  prepareSignup,
  printMemberInvite,
  saveProfileAction,
} from "@/lib/household/actions";
import { maximumDisplayNameCharacters } from "@/lib/household/display-name";
import {
  approveMcpConnectionAction,
  createScriptTokenAction,
  declineMcpConnectionAction,
  revokePrinterGrantAction,
  type McpConnectionDecision,
} from "@/lib/print/actions";
import { rememberViewerAccent } from "@/lib/household/shell-preferences";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";

// oauthProviderClient carries an agent's signed sign-in request through the passkey sign-in on /connect/sign-in.
const auth = createAuthClient({ plugins: [passkeyClient(), oauthProviderClient()] });

function check(result: { error?: { message?: string; code?: string } | null }) {
  if (!result.error) return;
  if (result.error.code?.includes("CANCEL") || result.error.code === "ERROR_CEREMONY_ABORTED")
    throw new Error("Passkey prompt closed. You can try again.");
  throw new Error(result.error.message || "The passkey could not be verified. Try again.");
}

/** `staysOnPage` is for a page a person reached by scanning paper, which continues where they are once signed in. */
export function PasskeySignIn({
  staysOnPage = false,
  className,
  children,
}: {
  staysOnPage?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const { pending, run, feedback } = useOperation();
  const router = useRouter();
  const button = (
    <Button
      pending={pending}
      onClick={() =>
        run(async () => {
          check(await auth.signIn.passkey());
          // When an agent's sign-in request is in the address, Better Auth is already sending the browser on to it.
          if (new URLSearchParams(window.location.search).has("sig")) return;
          if (staysOnPage) router.refresh();
          else await openStartPage();
        })
      }
    >
      <KeyRound aria-hidden />
      Sign in with a passkey
    </Button>
  );
  return (
    <div className={className}>
      {children ? (
        <div className="flex flex-wrap items-center gap-3">
          {button}
          {children}
        </div>
      ) : (
        button
      )}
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
  const nameField = useRef<HTMLInputElement>(null);
  const { pending, error, errorId, run, feedback } = useOperation(nameField);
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
      // People open this page from a printed slip, so a press can come before the page finishes loading.
      // React holds a press on a form action until then. A plain submit would reload and lose the slip's code.
      action={() =>
        run(async () => {
          const code = location.hash.slice(1);
          if (!hasRandomSecretShape(code)) throw new Error("Scan the complete QR code on your receipt.");
          if (!authenticated) {
            if (existing) check(await auth.signIn.passkey());
            else {
              if (!name.trim()) throw new Error("Enter your name.");
              const refusal = await prepareSignup(id, code, name);
              if (refusal) throw new Error(refusal.reason);
              check(await auth.passkey.addPasskey({ context: "claim", createSession: true }));
            }
            // Signed in now, so trying again skips the passkey. Joining this press's transition keeps
            // the button's words and the name field until the press ends.
            startTransition(() => setAuthenticated(true));
          }
          await confirmClaim(id, code);
          // A claim that works opens the printer, so reaching this line means the slip was refused.
          throw new Error(
            invitation
              ? "This invite has expired or was already used. Ask someone at the printer to print a new one."
              : "This claim receipt has expired or was already used. To start the printer over, hold the button on its board for 30 seconds, then follow the receipts it prints.",
          );
        })
      }
    >
      {!authenticated && !existing && (
        <label className="field">
          Your name
          <Input
            ref={nameField}
            name="name"
            autoComplete="nickname"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `your-name-hint ${errorId}` : "your-name-hint"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={maximumDisplayNameCharacters}
            required
          />
          <span id="your-name-hint">How you appear to people you share printers with</span>
        </label>
      )}
      <Button pending={pending} type="submit">
        {/* The key marks a passkey step. Someone already signed in claims or joins without one. */}
        {!authenticated && <KeyRound aria-hidden />}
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

/** Inside "People at this printer": print a member invite, preview it, or leave. */
export function MemberControls({
  printerId,
  printerName,
  onlyMember,
  invitePreview,
}: {
  printerId: string;
  printerName: string;
  onlyMember: boolean;
  /** The invite slip as it prints, with a sample code. Each printed invite gets its own. */
  invitePreview: ReactNode;
}) {
  const invite = useOperation();
  const leave = useOperation();
  const requestId = useRef<string | null>(null);
  const [queued, setQueued] = useState(false);
  return (
    <>
      <div>
        <Button
          variant="outline"
          pending={invite.pending}
          onClick={() =>
            invite.run(async () => {
              setQueued(false);
              requestId.current ??= crypto.randomUUID();
              if (!(await printMemberInvite(printerId, requestId.current)))
                throw new Error("You are no longer at this printer. Reload the page to see your printers.");
              requestId.current = null;
              setQueued(true);
            })
          }
        >
          <Printer aria-hidden />
          Print a member invite
        </Button>
      </div>
      <StatusLine message={queued ? "Member invite queued. Its code works for 30 minutes." : ""} />
      {invite.feedback}
      <Disclosure title="Preview member invite">{invitePreview}</Disclosure>
      <p className="text-meta">
        {onlyMember
          ? "You’re its only member. Leaving ends your access to this printer."
          : "Other people at this printer keep their access."}
      </p>
      <div>
        <Confirm
          trigger="Leave printer"
          title={`Leave ${printerName}?`}
          description="You will lose access to this printer, its shared notes, lists and groups you belong to only through it. Member invites you printed stop working."
          confirm={"Leave " + printerName}
          pending={leave.pending}
          onConfirm={() =>
            leave.run(async () => {
              await leavePrinter(printerId);
              // Leaving opens the account page, so reaching this line means the printer was already left.
              throw new Error("You no longer have access to this printer.");
            })
          }
        />
      </div>
      {leave.feedback}
    </>
  );
}

/**
 * The person's display name and, in full mode, their photo. A chosen photo is stored at once and
 * becomes theirs when saved.
 */
export function ProfileForm({
  name,
  photoMediaId,
  color,
  photosAllowed,
}: {
  name: string;
  photoMediaId: string | null;
  color: string | undefined;
  photosAllowed: boolean;
}) {
  const photoUpload = useOperation();
  const nameField = useRef<HTMLInputElement>(null);
  const save = useOperation(nameField);
  const [draftName, setDraftName] = useState(name);
  const [chosenPhotoMediaId, setChosenPhotoMediaId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        save.run(async () => {
          setSaved(false);
          if (!draftName.trim()) throw new Error("Enter your name.");
          const refusal = await saveProfileAction(draftName, chosenPhotoMediaId);
          if (refusal) throw new Error(refusal.reason);
          setChosenPhotoMediaId(null);
          setSaved(true);
        });
      }}
    >
      {photosAllowed && (
        <PhotoPicker
          label="Change profile photo"
          pending={photoUpload.pending}
          disabled={save.pending}
          onFile={(photo) =>
            photoUpload.run(async () => {
              setSaved(false);
              setChosenPhotoMediaId(await uploadPhoto(photo, "profile"));
            })
          }
        >
          <Avatar name={draftName.trim() || name} color={color} photoMediaId={chosenPhotoMediaId ?? photoMediaId} />
        </PhotoPicker>
      )}
      <label className="field">
        Your name
        <Input
          ref={nameField}
          name="displayName"
          autoComplete="nickname"
          required
          aria-invalid={save.error ? true : undefined}
          aria-describedby={save.error ? save.errorId : undefined}
          maxLength={maximumDisplayNameCharacters}
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
        />
      </label>
      {/* A photo still uploading has no ID to save yet. */}
      <Button type="submit" pending={save.pending} disabled={photoUpload.pending}>
        Save profile
      </Button>
      <StatusLine message={saved ? "Profile saved" : ""} />
      {photoUpload.feedback}
      {save.feedback}
    </form>
  );
}

export function AddPasskeyButton({ name }: { name: string }) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [added, setAdded] = useState(false);
  // The block keeps the button its own width in the section's grid.
  return (
    <>
      <div>
        <Button
          variant="outline"
          pending={pending}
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
          Add passkey
        </Button>
      </div>
      <StatusLine message={added ? "Passkey added" : ""} />
      {feedback}
    </>
  );
}

export function SignOutButton() {
  const { pending, run, feedback } = useOperation();
  return (
    <>
      <Button
        variant="outline"
        pending={pending}
        onClick={() =>
          run(async () => {
            check(await auth.signOut());
            rememberViewerAccent(null);
            window.location.replace("/");
          })
        }
      >
        <LogOut aria-hidden />
        Sign out
      </Button>
      {feedback}
    </>
  );
}

/** Copies a command or token. It says so in place, since the app shows no toasts. */
export function CopyButton({ value }: { value: string }) {
  const [outcome, setOutcome] = useState<"copied" | "blocked" | null>(null);
  useEffect(() => {
    if (outcome !== "copied") return;
    const timer = window.setTimeout(() => setOutcome(null), 2000);
    return () => window.clearTimeout(timer);
  }, [outcome]);
  return (
    <>
      <Button
        variant="outline"
        type="button"
        onClick={async () => {
          // Browsers offer the clipboard only on secure pages, such as https and localhost.
          if (!navigator.clipboard) return setOutcome("blocked");
          try {
            await navigator.clipboard.writeText(value);
            setOutcome("copied");
          } catch (error) {
            // The browser refuses when the page lacks focus or clipboard permission.
            if (!(error instanceof DOMException)) throw error;
            setOutcome("blocked");
          }
        }}
      >
        <Copy aria-hidden="true" />
        {outcome === "copied" ? "Copied" : "Copy"}
      </Button>
      <span className="sr-only" role="status">
        {outcome === "copied" ? "Copied to clipboard" : ""}
      </span>
      {outcome === "blocked" && (
        <p className="error" role="alert">
          Select the text and copy it manually.
        </p>
      )}
    </>
  );
}

/** Makes a token a script prints with. The token shows once, here. `howToPrint` explains using it. */
export function ScriptTokenControls({ printerId, howToPrint }: { printerId: string; howToPrint: ReactNode }) {
  const labelField = useRef<HTMLInputElement>(null);
  const { pending, error, errorId, run, feedback } = useOperation(labelField);
  const [label, setLabel] = useState("");
  const [newToken, setNewToken] = useState<string | null>(null);
  return (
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
        });
      }}
    >
      <h2>Script token</h2>
      <label className="field">
        Token name
        <Input
          ref={labelField}
          name="tokenLabel"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Morning weather…"
          maxLength={60}
          required
        />
      </label>
      <div>
        <Button type="submit" pending={pending}>
          <KeyRound aria-hidden="true" />
          Create token
        </Button>
      </div>
      <StatusLine message={newToken ? "Copy this token now. It is shown once." : ""} />
      {newToken && (
        <div className="stack compact">
          <code translate="no">{newToken}</code>
          <div>
            <CopyButton value={newToken} />
          </div>
        </div>
      )}
      {feedback}
      <Disclosure title="Print with a token">{howToPrint}</Disclosure>
    </form>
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
  const allow = useOperation();
  const deny = useOperation();
  const [printerId, setPrinterId] = useState(printers[0].id);
  const [decided, setDecided] = useState<"allowed" | "denied" | null>(null);
  const printer = printers.find((candidate) => candidate.id === printerId)!;
  function decide(
    operation: ReturnType<typeof useOperation>,
    outcome: "allowed" | "denied",
    decision: () => Promise<McpConnectionDecision>,
  ) {
    operation.run(async () => {
      const result = await decision();
      if (result.outcome === "refused") throw new Error(result.reason);
      // The decision is final. Better Auth hands the browser back to the client with it, and a client
      // that is an app may leave this page open, so the page says what happened.
      setDecided(outcome);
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
        {clientName} can preview receipts, print and read the status of its own prints at{" "}
        <PrinterName name={printer.name} />.
      </p>
      <div className="actions">
        <Button
          pending={allow.pending}
          disabled={deny.pending || decided !== null}
          onClick={() => decide(allow, "allowed", () => approveMcpConnectionAction(signedOAuthQuery, printerId))}
        >
          Allow access
        </Button>
        <Button
          variant="outline"
          pending={deny.pending}
          disabled={allow.pending || decided !== null}
          onClick={() => decide(deny, "denied", () => declineMcpConnectionAction(signedOAuthQuery))}
        >
          Deny
        </Button>
      </div>
      <StatusLine
        message={decided ? `Access ${decided === "allowed" ? "allowed" : "denied"}. Continue in ${clientName}.` : ""}
      />
      {allow.feedback}
      {deny.feedback}
    </div>
  );
}

/** Denies an agent for a person with no printer to give it, so the agent stops waiting for an answer. */
export function McpConnectionDenyForm({ signedOAuthQuery, clientName }: { signedOAuthQuery: string; clientName: string }) {
  const { pending, run, feedback } = useOperation();
  const [denied, setDenied] = useState(false);
  return (
    <div className="stack">
      <div className="actions">
        <Button
          variant="outline"
          pending={pending}
          disabled={denied}
          onClick={() =>
            run(async () => {
              const result = await declineMcpConnectionAction(signedOAuthQuery);
              if (result.outcome === "refused") throw new Error(result.reason);
              setDenied(true);
              window.location.assign(result.continueAt);
            })
          }
        >
          Deny
        </Button>
      </div>
      <StatusLine message={denied ? `Access denied. Continue in ${clientName}.` : ""} />
      {feedback}
    </div>
  );
}

/** The person's agents and script tokens at one printer, each with Revoke. */
export function PrinterConnectionList({
  printerName,
  connections,
}: {
  printerName: string;
  connections: { id: string; displayLabel: string; kind: "MCP" | "Token" }[];
}) {
  return connections.map((connection) => (
    <PrinterConnectionRow key={connection.id} printerName={printerName} connection={connection} />
  ));
}

function PrinterConnectionRow({
  printerName,
  connection,
}: {
  printerName: string;
  connection: { id: string; displayLabel: string; kind: "MCP" | "Token" };
}) {
  const { pending, run, feedback } = useOperation();
  return (
    <>
      <div className="list-row">
        <span>
          {connection.displayLabel}
          <small className="text-meta block">{connection.kind}</small>
        </span>
        <Confirm
          trigger="Revoke"
          triggerLabel={"Revoke " + connection.displayLabel}
          title={`Revoke ${connection.displayLabel}?`}
          description={
            connection.kind === "MCP"
              ? `This connection loses access to ${printerName} at once. To use it again, connect it again.`
              : `Scripts using this token stop printing on ${printerName} at once.`
          }
          confirm="Revoke connection"
          pending={pending}
          onConfirm={() =>
            run(async () => {
              const refusal = await revokePrinterGrantAction(connection.id);
              if (refusal) throw new Error(refusal.reason);
            })
          }
        />
      </div>
      {feedback}
    </>
  );
}
