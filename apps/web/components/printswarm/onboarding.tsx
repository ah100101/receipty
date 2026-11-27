"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader, Workspace } from "./shell-parts";
import { Choice, Unavailable } from "./common";
import { Slip } from "./slip";
import { PrinterName, PrinterTile } from "./identity";
import { ReviewLink, reviewHref, updateReview, useReview } from "./review";
import { submitSlip } from "./destination";
import { readImage } from "./image-file";
import { messageDocument } from "@/lib/prototype/print-document";
import { day, people, PROTOTYPE_NOW, type Printer } from "@/lib/prototype/fixtures";

const gift: Printer = {
  id: "pebble",
  name: "pebble",
  color: "rose",
  icon: "fig",
  members: [],
  voice: "A curious little printer with a warm voice.",
  quiet: false,
};
export function Claim({ claimCode, passkey = false }: { claimCode: string; passkey?: boolean }) {
  const { data, scenario, viewer, name, mode, query } = useReview();
  const router = useRouter();
  const [account, setAccount] = useState("new");
  const [displayName, setDisplayName] = useState(name);
  const claimed = !!data.claims[claimCode] || scenario === "claimed";
  const expired = scenario === "claim-expired" || claimCode === "expired";
  const valid = ["kitchen", "expired"].includes(claimCode);
  const doc = messageDocument(
    "Meet your printer",
    "Ownership claim",
    gift.id,
    "Return to your usual Wi-Fi, then scan this slip to claim your printer.",
  );
  doc.elements.push({ type: "qr", label: "Claim your printer", href: "/claim/" + claimCode });
  function finish() {
    if (expired || claimed || !valid || !displayName.trim()) return;
    updateReview((s) => ({
      ...s,
      claims: { ...s.claims, [claimCode]: viewer },
      printers: [...s.printers.filter((p) => p.id !== gift.id), { ...gift, members: [viewer] }],
      profiles: {
        ...s.profiles,
        [viewer]: {
          ...s.profiles[viewer],
          name: account === "new" ? displayName.trim() : name,
          passkeys: s.profiles[viewer]?.passkeys ?? ["This device"],
        },
      },
    }));
    router.push(
      reviewHref(
        "/printers/" + gift.id + "/welcome",
        query,
        scenario === "guest" || scenario === "no-printer" ? { scenario: "normal" } : {},
      ),
    );
  }
  return (
    <Workspace
      rail={
        <>
          <h2>Claim slip</h2>
          <Slip document={doc} printer={gift} />
        </>
      }
    >
      <PageHeader
        icon={<PrinterTile printer={gift} size={40} />}
        title={passkey ? "Join with a passkey" : "Meet your printer"}
        subtitle="Printer setup"
      />
      <div className="content">
        <section className="card stack">
          {!valid || expired || claimed ? (
            <>
              <h2>
                {claimed
                  ? "Already claimed"
                  : expired
                    ? "This claim slip expired"
                    : "Unknown claim slip"}
              </h2>
              <p>
                {claimed
                  ? "Use a member invite from someone at this printer."
                  : "Print a fresh claim slip at the printer and scan its code."}
              </p>
            </>
          ) : passkey ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                finish();
              }}
            >
              <Choice label="Account" value={account} onChange={setAccount}>
                <option value="new">Create an account</option>
                <option value="existing">Use an existing account</option>
              </Choice>
              {account === "new" ? (
                <label className="field">
                  Display name
                  <Input
                    name="displayName"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </label>
              ) : (
                <p>Sign in as {name} with your existing passkey.</p>
              )}
              <p className="text-meta">The prototype simulates your device’s passkey prompt.</p>
              <Button type="submit">
                {account === "new" ? "Create passkey and claim" : "Sign in and claim"}
              </Button>
            </form>
          ) : (
            <>
              <div className="row">
                <PrinterTile printer={gift} />
                <PrinterName printer={gift} />
              </div>
              <p>Connect your account to the printer that printed this slip.</p>
              <ReviewLink className="button primary" href={"/claim/" + claimCode + "/passkey"}>
                Claim this printer
              </ReviewLink>
              {scenario !== "guest" && (
                <Button variant="outline" onClick={finish}>
                  Continue as {name}
                </Button>
              )}
            </>
          )}
        </section>
        {claimed && data.claims[claimCode] === viewer && (
          <ReviewLink
            className="text-link"
            href={"/printers/" + gift.id + (mode === "service" ? "/console" : "")}
          >
            Open printer
          </ReviewLink>
        )}
      </div>
    </Workspace>
  );
}
export function Welcome({ printerId }: { printerId: string }) {
  const { owned, scenario, mode, query, data } = useReview();
  const router = useRouter();
  const printer = owned.find((p) => p.id === printerId);
  const [name, setName] = useState(printer?.name ?? "");
  const [icon, setIcon] = useState(printer?.icon ?? "pip");
  const [voice, setVoice] = useState(printer?.voice ?? "");
  if (!printer || scenario === "guest") return <Unavailable />;
  const destination = data.pendingInvite
    ? "/group-invites/" + data.pendingInvite
    : "/printers/" + printerId + (mode === "service" ? "/console" : "");
  return (
    <Workspace
      rail={
        <>
          <h2>Welcome slip</h2>
          <Slip
            printer={{ ...printer, name, icon }}
            document={messageDocument(
              "Welcome, " + name + "!",
              "Your printer is ready",
              printerId,
              "The next slip starts with you.",
            )}
          />
        </>
      }
    >
      <PageHeader
        title="Make this printer yours"
        icon={<PrinterTile printer={{ ...printer, icon }} size={40} />}
        subtitle="Name, icon and voice"
      />
      <div className="content">
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            updateReview((s) => ({
              ...s,
              printers: s.printers.map((p) =>
                p.id === printerId
                  ? {
                      ...p,
                      name: name.trim().toLowerCase(),
                      icon,
                      voice: scenario === "budget" ? p.voice : voice,
                    }
                  : p,
              ),
            }));
            router.push(reviewHref(destination, query));
          }}
        >
          <label className="field">
            Printer name
            <Input
              name="printerName"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <Choice label="Pixel icon" value={icon} onChange={setIcon}>
            {["pip", "biscuit", "lantern", "fig", "folio", "leaf"].map((id) => (
              <option key={id}>{id}</option>
            ))}
          </Choice>
          {mode !== "service" &&
            (scenario === "budget" ? (
              <p>Your printer will use its default voice.</p>
            ) : (
              <label className="field">
                Voice prompt (optional)
                <Textarea value={voice} onChange={(e) => setVoice(e.target.value)} name="persona" />
              </label>
            ))}
          <div className="actions">
            <Button type="submit">Save and continue</Button>
            <ReviewLink className="button" href={destination}>
              Skip for now
            </ReviewLink>
          </div>
        </form>
      </div>
    </Workspace>
  );
}
export function MemberInvite({
  printerId,
  memberInviteCode,
}: {
  printerId: string;
  memberInviteCode: string;
}) {
  const { data, viewer, scenario, mode, name, query } = useReview();
  const router = useRouter();
  const printer = data.printers.find((p) => p.id === printerId);
  const expired = scenario === "invite-expired" || memberInviteCode === "expired";
  if (!printer || !["household", "kitchen", "expired"].includes(memberInviteCode))
    return <Unavailable message="This printer invite is unknown. Ask for a fresh slip." />;
  const member = printer.members.includes(viewer) && scenario !== "lost-phone";
  function join() {
    if (member || expired) return;
    updateReview((s) => ({
      ...s,
      printers: s.printers.map((p) =>
        p.id === printerId
          ? { ...p, members: [...new Set([...p.members, viewer])] }
          : scenario === "lost-phone"
            ? { ...p, members: p.members.filter((id) => id !== viewer) }
            : p,
      ),
      freshAccounts:
        scenario === "lost-phone" ? [...new Set([...s.freshAccounts, viewer])] : s.freshAccounts,
    }));
    router.push(
      reviewHref(
        "/printers/" + printerId + (mode === "service" ? "/console" : ""),
        query,
        ["guest", "no-printer", "lost-phone"].includes(scenario) ? { scenario: "normal" } : {},
      ),
    );
  }
  return (
    <Workspace
      rail={
        <>
          <h2>At the printer</h2>
          <div className="row">
            <PrinterTile printer={printer} />
            <PrinterName printer={printer} />
          </div>
        </>
      }
    >
      <PageHeader title="Printer invitation" subtitle="Join a shared printer" />
      <div className="content">
        <section className="card stack">
          <h2>
            {expired
              ? "This invitation expired"
              : member
                ? "You’re already a member"
                : "Join " + printer.name + "?"}
          </h2>
          <p>
            {expired
              ? "Ask someone at the printer for a fresh member invite."
              : "Members share the printer’s groups, history and kitchen lists. Private chats and personal lists belong to each account."}
          </p>
          {!expired &&
            (member ? (
              <ReviewLink
                className="button"
                href={"/printers/" + printerId + (mode === "service" ? "/console" : "")}
              >
                Open printer
              </ReviewLink>
            ) : (
              <Button onClick={join}>
                {scenario === "lost-phone" ? "Join with a new account" : "Join as " + name}
              </Button>
            ))}
        </section>
      </div>
    </Workspace>
  );
}
export function NewGroup() {
  const { owned, query, mode, scenario } = useReview();
  const router = useRouter();
  const [printerId, setPrinterId] = useState(owned[0]?.id ?? "");
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  if (mode === "service" || scenario === "guest" || !owned.length)
    return <Unavailable message="Claim a printer to create or join a group." />;
  return (
    <Workspace
      rail={
        <>
          <h2>Group membership</h2>
          <p>Everyone at a member printer can send slips to the group.</p>
        </>
      }
    >
      <PageHeader
        title="Create or join a group"
        subtitle="Give your printers a shared place to print."
      />
      <div className="content">
        <Tabs defaultValue="create">
          <TabsList>
            <TabsTrigger value="create">Create</TabsTrigger>
            <TabsTrigger value="scan">Scan invite</TabsTrigger>
          </TabsList>
          <TabsContent value="create">
            <form
              className="card stack"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name")).trim();
                if (!name) return;
                const id = crypto.randomUUID();
                updateReview((s) => ({
                  ...s,
                  groups: [...s.groups, { id, name, image, printerIds: [printerId] }],
                }));
                router.push(reviewHref("/groups/" + id, query));
              }}
            >
              <label className="field">
                Group name
                <Input name="name" required placeholder="Sunday supper…" />
              </label>
              <label className="field">
                Group image (optional)
                <Input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file)
                      try {
                        setImage(await readImage(file));
                      } catch (reason) {
                        setError(String(reason));
                      }
                  }}
                />
              </label>
              <Choice label="Founding printer" value={printerId} onChange={setPrinterId}>
                {owned.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Choice>
              {error && <p role="alert">{error}</p>}
              <Button type="submit">Create group</Button>
            </form>
          </TabsContent>
          <TabsContent value="scan">
            <div className="card stack">
              <h2>Scan a printed group invite</h2>
              <p>Open the code with your phone’s camera, or try the Friday Friends sample slip.</p>
              <ReviewLink className="button" href="/group-invites/friday-friends">
                Open sample invite
              </ReviewLink>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </Workspace>
  );
}
export function GroupInvite({ groupInviteCode }: { groupInviteCode: string }) {
  const { data, owned, viewer, scenario, mode, query } = useReview();
  const router = useRouter();
  const invite =
    data.invites[groupInviteCode] ??
    (["friday-friends", "book-club", "expired"].includes(groupInviteCode)
      ? {
          groupId: groupInviteCode === "expired" ? "friday-friends" : groupInviteCode,
          expires: PROTOTYPE_NOW + (groupInviteCode === "expired" ? -1 : 60) * day,
        }
      : undefined);
  const group = data.groups.find((g) => g.id === invite?.groupId);
  const [selection, setSelection] = useState("");
  const printer = owned.find((p) => p.id === selection) ?? owned[0];
  if (!group || !invite || mode === "service")
    return <Unavailable message="This group invite is unavailable." />;
  const expired = invite.expires <= PROTOTYPE_NOW || scenario === "invite-expired";
  const member = printer && group.printerIds.includes(printer.id);
  function join() {
    if (expired || member || !printer || !group) return;
    const notice = messageDocument(
      printer.name + " joined " + group.name,
      "To " + group.name,
      printer.id,
      people[viewer] + " joined through " + printer.name + ".",
    );
    const welcome = messageDocument(
      "Welcome to " + group.name + ", " + printer.name + "!",
      "To " + printer.name,
      printer.id,
      "Your first group slip.",
    );
    if (group.printerIds.length)
      submitSlip({
        document: notice,
        destinations: group.printerIds,
        viewer,
        scenario,
        groupId: group.id,
        action: "joined the group",
      });
    submitSlip({ document: welcome, destinations: [printer.id], viewer, scenario });
    updateReview((s) => ({
      ...s,
      pendingInvite: "",
      groups: s.groups.map((g) =>
        g.id === group.id ? { ...g, printerIds: [...new Set([...g.printerIds, printer.id])] } : g,
      ),
    }));
    router.push(reviewHref("/groups/" + group.id, query));
  }
  return (
    <Workspace
      rail={
        <>
          <h2>Member printers</h2>
          {data.printers
            .filter((p) => group.printerIds.includes(p.id))
            .map((p) => (
              <div key={p.id} className="row">
                <PrinterTile printer={p} />
                <PrinterName printer={p} />
              </div>
            ))}
        </>
      }
    >
      <PageHeader title={group.name} subtitle="Group invitation" />
      <div className="content">
        <section className="card stack">
          {expired ? (
            <>
              <h2>This invitation expired</h2>
              <p>Ask a group member to print another invite.</p>
            </>
          ) : !printer || scenario === "guest" ? (
            <>
              <h2>Claim a printer first</h2>
              <p>Come back to this slip after joining your printer.</p>
              <Button
                onClick={() => {
                  updateReview((s) => ({ ...s, pendingInvite: groupInviteCode }));
                  router.push(reviewHref("/claim/kitchen", query));
                }}
              >
                Claim a printer
              </Button>
            </>
          ) : (
            <>
              <Choice label="Printer to join" value={printer.id} onChange={setSelection}>
                {owned.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Choice>
              <p>
                {member
                  ? printer.name + " is already a member."
                  : printer.members.map((id) => people[id]).join(" and ") +
                    " will join through " +
                    printer.name +
                    "."}
              </p>
              {member ? (
                <ReviewLink className="button primary" href={"/groups/" + group.id}>
                  Open group
                </ReviewLink>
              ) : (
                <Button onClick={join}>Join {group.name}</Button>
              )}
            </>
          )}
        </section>
      </div>
    </Workspace>
  );
}
