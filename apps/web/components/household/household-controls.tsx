"use client";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { createAuthClient } from "better-auth/client";
import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { passkeyClient } from "@better-auth/passkey/client";
import { unstable_rethrow, useRouter } from "next/navigation";
import { Copy, KeyRound, LogOut, Plus, Printer } from "lucide-react";
import { Choice, Confirm } from "./common";
import { Disclosure } from "./disclosure";
import { Avatar } from "./identity";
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

// oauthProviderClient carries an agent's signed sign-in request through the passkey sign-in on /connect/sign-in.
const auth = createAuthClient({ plugins: [passkeyClient(), oauthProviderClient()] });

/** Runs one action at a time for a form, and shows its failure message. */
export function useOperation() {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  function run(action: () => Promise<void>) {
    setError("");
    start(async () => {
      try {
        await action();
      } catch (cause) {
        // An action that redirects throws Next's redirect, which Next handles. It is not a failure to show.
        unstable_rethrow(cause);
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

/** `staysOnPage` is for a page a person reached by scanning paper, which continues where they are once signed in. */
export function PasskeySignIn({ staysOnPage = false }: { staysOnPage?: boolean }) {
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
            if (staysOnPage) router.refresh();
            else await openStartPage();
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
          await confirmClaim(id, code);
          // A claim that works opens the printer, so reaching this line means the slip was refused.
          throw new Error("This slip can no longer be used.");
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
            maxLength={maximumDisplayNameCharacters}
            required
          />
        </label>
      )}
      <Button disabled={pending || (!authenticated && !existing && !name.trim())} type="submit">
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
  const { pending, run, feedback } = useOperation();
  const requestId = useRef<string | null>(null);
  const [queued, setQueued] = useState(false);
  return (
    <>
      <div>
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
          Print a member invite
        </Button>
      </div>
      {queued && (
        <p className="text-meta" role="status">
          Member invite queued. Its code works for 30 minutes.
        </p>
      )}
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
          description="You will lose access to this printer, its shared lists and groups you belong to only through it. Member invites you printed stop working."
          confirm={"Leave " + printerName}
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
  const { pending, run, feedback } = useOperation();
  const [draftName, setDraftName] = useState(name);
  const [chosenPhotoMediaId, setChosenPhotoMediaId] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const changed = draftName.trim() !== name || chosenPhotoMediaId !== null;
  return (
    <form
      className="profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        run(async () => {
          setSaved(false);
          if (!(await saveProfileAction(draftName, chosenPhotoMediaId))) throw new Error("Could not save your profile.");
          setChosenPhotoMediaId(null);
          setSaved(true);
        });
      }}
    >
      {photosAllowed && (
        <PhotoPicker
          label="Change profile photo"
          disabled={pending}
          onFile={(photo) =>
            run(async () => {
              setSaved(false);
              setChosenPhotoMediaId(await uploadPhoto(photo, "profile"));
            })
          }
        >
          <Avatar name={draftName.trim() || name} color={color} photoMediaId={chosenPhotoMediaId ?? photoMediaId} />
        </PhotoPicker>
      )}
      <label className="field">
        Display name
        <Input
          name="displayName"
          autoComplete="nickname"
          required
          maxLength={maximumDisplayNameCharacters}
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
        />
      </label>
      <Button type="submit" disabled={pending || !draftName.trim() || !changed}>
        Save profile
      </Button>
      {saved && (
        <p className="text-meta" role="status">
          Profile saved
        </p>
      )}
      {feedback}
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
          Add passkey
        </Button>
      </div>
      {added && <p role="status">Passkey added.</p>}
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
        disabled={pending}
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
        <Copy aria-hidden />
        {outcome === "copied" ? "Copied" : "Copy"}
      </Button>
      {outcome === "blocked" && (
        <p className="text-meta" role="alert">
          Select the text and copy it manually.
        </p>
      )}
    </>
  );
}

/** Makes a token a script prints with. The token shows once, here. `howToPrint` explains using it. */
export function ScriptTokenControls({ printerId, howToPrint }: { printerId: string; howToPrint: ReactNode }) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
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
          router.refresh();
        });
      }}
    >
      <h2>Script token</h2>
      <label className="field">
        Token name
        <Input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Morning weather…"
          maxLength={60}
          required
        />
      </label>
      <div>
        <Button type="submit" disabled={pending || !label.trim()}>
          <KeyRound aria-hidden />
          Create token
        </Button>
      </div>
      {newToken && (
        <div className="stack compact" role="status">
          <p>Copy this token now. It is shown once.</p>
          <code>{newToken}</code>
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
        {clientName} can preview slips, print and read the status of its own prints at{" "}
        <span className="font-printer">{printer.name}</span>.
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

/** The person's agents and script tokens at one printer, each with Revoke. */
export function PrinterConnectionList({
  printerName,
  connections,
}: {
  printerName: string;
  connections: { id: string; displayLabel: string; kind: "MCP" | "Token" }[];
}) {
  const router = useRouter();
  const { run, feedback } = useOperation();
  return (
    <>
      {connections.map((connection) => (
        <div key={connection.id} className="list-row">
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
            onConfirm={() =>
              run(async () => {
                if (!(await revokePrinterGrantAction(connection.id))) throw new Error("This connection is already revoked.");
                router.refresh();
              })
            }
          />
        </div>
      ))}
      {feedback}
    </>
  );
}
