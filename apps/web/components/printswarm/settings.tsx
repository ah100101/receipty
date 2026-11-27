"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Confirm, Unavailable } from "./common";
import { Disclosure } from "./disclosure";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, useReview, reviewHref, updateReview } from "./review";
import { Slip } from "./slip";
import { QuietHours } from "./quiet-hours";
import { PrinterIdentityForm } from "./printer-identity-form";
import { Avatar, PrinterName, PrinterTile } from "./identity";
import { submitSlip } from "./destination";
import { readImage } from "./image-file";
import { messageDocument } from "@/lib/prototype/print-document";
import { people } from "@/lib/prototype/fixtures";

export function PrinterSettings({ printerId }: { printerId: string }) {
  const { data, owned, scenario, viewer, mode } = useReview();
  const printer = owned.find((p) => p.id === printerId);
  const [left, setLeft] = useState("");
  const [issued, setIssued] = useState(false);
  if (left === viewer)
    return (
      <>
        <PageHeader title="Printer settings" />
        <div className="content">
          <p role="status">
            {"You left " + data.printers.find((p) => p.id === printerId)?.name + "."}
          </p>
          <ReviewLink className="text-link" href="/account">
            Open account
          </ReviewLink>
        </div>
      </>
    );
  if (!printer || scenario === "guest") return <Unavailable />;
  const href = "/printers/" + printerId + "/member-invites/household";
  const invite = messageDocument(
    "Join my printer",
    "Member invitation",
    printerId,
    "Share " + printer.name + " and its groups. Your private chats and personal lists stay yours.",
  );
  invite.elements.push({ type: "qr", href, label: "Join this printer" });
  return (
    <Workspace>
      <PageHeader
        title="Printer settings"
        back={{
          href: "/printers/" + printerId + (mode === "service" ? "/console" : ""),
          label: "Back to " + printer.name,
        }}
      />
      <div className="content settings-content">
        <PrinterIdentityForm
          key={printer.id + viewer}
          printer={printer}
          printers={data.printers}
          nameLabel={mode === "service" ? "Printer name" : "Printer and agent name"}
          editVoice={mode !== "service" && scenario !== "budget"}
          submitLabel="Save changes"
          onSave={(identity) => {
            updateReview((s) => ({
              ...s,
              printers: s.printers.map((p) => (p.id === printer.id ? { ...p, ...identity } : p)),
            }));
            toast.success("Printer updated");
          }}
        />
        <QuietHours
          key={[printerId, viewer, scenario].join("/")}
          printer={printer}
          scenario={scenario}
        />
        <Disclosure
          title={
            <>
              People at this printer <small>{printer.members.length}</small>
            </>
          }
        >
          {printer.members.map((id) => (
            <div className="row" key={id}>
              <Avatar color={printer.color} name={people[id]} image={data.profiles[id]?.avatar} />
              {data.profiles[id]?.name ?? people[id]}
            </div>
          ))}
          <div>
            <Button
              variant="outline"
              onClick={() => {
                submitSlip({
                  document: invite,
                  destinations: [printerId],
                  viewer,
                  scenario,
                });
                setIssued(true);
                toast.success("Member invite queued");
              }}
            >
              Print a member invite
            </Button>
          </div>
          <Disclosure title="Preview member invite">
            <Slip document={invite} printer={printer} />
          </Disclosure>
          {issued && (
            <ReviewLink className="text-link" href={href}>
              Open member invite
            </ReviewLink>
          )}
          <p className="text-meta">
            {printer.members.length === 1
              ? "You’re its only member. Leaving ends your access to this printer."
              : "Other people at this printer keep their access."}
          </p>
          <div>
            <Confirm
              trigger="Leave printer"
              title={"Leave " + printer.name + "?"}
              description="You will lose access to this printer, its shared lists and groups you belong to only through it."
              confirm={"Leave " + printer.name}
              onConfirm={() => {
                setLeft(viewer);
                updateReview((s) => ({
                  ...s,
                  printers: s.printers.map((p) =>
                    p.id === printerId
                      ? {
                          ...p,
                          members: p.members.filter((id) => id !== viewer),
                        }
                      : p,
                  ),
                }));
              }}
            />
          </div>
        </Disclosure>
      </div>
    </Workspace>
  );
}
export function Account() {
  const { viewer, scenario } = useReview();
  return <AccountForm key={viewer + scenario} />;
}
function AccountForm() {
  const { data, viewer, owned, name, scenario, query } = useReview();
  const router = useRouter();
  const profile = data.profiles[viewer] ?? {
    name,
    passkeys: ["This device"],
    avatar: undefined,
  };
  const [draftName, setDraftName] = useState(profile.name);
  const [image, setImage] = useState(profile.avatar);
  if (scenario === "guest")
    return (
      <>
        <PageHeader title="Signed out" />
        <div className="content">
          <ReviewLink
            className="button"
            href={reviewHref("/account", query, { scenario: "normal" })}
          >
            Sign in as {name}
          </ReviewLink>
        </div>
      </>
    );
  return (
    <Workspace>
      <PageHeader
        title="Account"
        icon={<Avatar name={name} image={profile.avatar} color={owned[0]?.color} />}
      />
      <div className="content">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draftName.trim()) return;
            updateReview((s) => ({
              ...s,
              profiles: {
                ...s.profiles,
                [viewer]: { ...profile, name: draftName.trim(), avatar: image },
              },
            }));
            toast.success("Profile saved");
          }}
        >
          <label className="field">
            Display name
            <Input
              name="displayName"
              autoComplete="nickname"
              required
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
            />
          </label>
          <label className="field">
            Avatar
            <Input
              type="file"
              name="avatar"
              accept="image/*"
              onChange={async (e) => {
                if (e.target.files?.[0])
                  try {
                    setImage(await readImage(e.target.files[0]));
                  } catch (reason) {
                    toast.error(String(reason));
                  }
              }}
            />
          </label>
          <Button
            type="submit"
            disabled={
              !draftName.trim() || (draftName.trim() === profile.name && image === profile.avatar)
            }
          >
            Save profile
          </Button>
        </form>
        <section className="stack">
          <h2>Passkeys</h2>
          {profile.passkeys.map((key) => (
            <div key={key} className="row">
              <KeyRound size={18} />
              {key}
            </div>
          ))}
          {profile.passkeys.length === 1 && (
            <div>
              <Button
                variant="outline"
                onClick={() =>
                  updateReview((s) => ({
                    ...s,
                    profiles: {
                      ...s.profiles,
                      [viewer]: {
                        ...profile,
                        passkeys: [...profile.passkeys, "Second passkey"],
                      },
                    },
                  }))
                }
              >
                Add passkey
              </Button>
            </div>
          )}
        </section>
        <Disclosure title="Your printers">
          {owned.map((printer) => (
            <ReviewLink
              className="nav-item"
              key={printer.id}
              href={"/printers/" + printer.id + "/settings"}
            >
              <PrinterTile printer={printer} />
              <PrinterName printer={printer} />
            </ReviewLink>
          ))}
          {!owned.length && (
            <ReviewLink href="/claim/kitchen" className="text-link">
              Claim a printer
            </ReviewLink>
          )}
        </Disclosure>
        <div>
          <Button
            variant="ghost"
            onClick={() => router.replace(reviewHref("/account", query, { scenario: "guest" }))}
          >
            Sign out
          </Button>
        </div>
      </div>
    </Workspace>
  );
}
