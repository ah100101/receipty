"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm, Unavailable } from "./common";
import { Disclosure } from "./disclosure";
import { PageHeader, PrinterPageHeader, Workspace } from "./shell-parts";
import { ReviewLink, useReview, updateReview } from "./review";
import { Slip } from "./slip";
import { QuietHours } from "./quiet-hours";
import { PrinterIdentityForm } from "./printer-identity-form";
import { Avatar } from "./identity";
import { submitSlip } from "./destination";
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
      <PrinterPageHeader printer={printer} section="settings" serviceMode={mode === "service"} />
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
        <div className="printer-preferences workspace-aside">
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
      </div>
    </Workspace>
  );
}
