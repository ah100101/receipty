"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Choice, Confirm, Unavailable } from "./common";
import { Disclosure } from "./disclosure";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, updateReview } from "./review";
import { useDestination, submitSlip } from "./destination";
import { GroupMosaic, PrinterTile, PrinterName } from "./identity";
import { day, people, PROTOTYPE_NOW } from "@/lib/prototype/fixtures";
import { messageDocument } from "@/lib/prototype/print-document";
import { Slip } from "./slip";
import { toast } from "sonner";
import { PhotoPicker } from "./photo-picker";
export function GroupSettings({ groupId }: { groupId: string }) {
  const { group, targets, allowed, owned, data, viewer, scenario, base } = useDestination({
    groupId,
  });
  const [days, setDays] = useState("60");
  const [code, setCode] = useState("");
  const [readingPhoto, setReadingPhoto] = useState(false);
  const [image, setImage] = useState<string>();
  if (!group || !allowed) return <Unavailable />;
  const sender = owned.find((p) => group.printerIds.includes(p.id))!;
  const invite = messageDocument(
    "Group invitation",
    "To " + group.name,
    sender.id,
    "Add your printer to " + group.name + ". Valid for " + days + " days.",
  );
  invite.elements.push({
    type: "qr",
    href: "/group-invites/" + (code || group.id),
    label: "Join the group",
  });
  function changeGroup(patch: Partial<typeof group>) {
    updateReview((s) => ({
      ...s,
      groups: s.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
    }));
  }
  return (
    <Workspace>
      <PageHeader
        title="Group settings"
        back={{ href: base, parent: group.name, display: "mobile-icon" }}
      />
      <div className="content detail-content group-settings-content">
        <form
          className="profile-form"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name")).trim();
            if (name) {
              changeGroup({ name, image: image ?? group.image });
              toast.success("Group updated");
            }
          }}
        >
          <PhotoPicker
            label="Change group photo"
            onPhoto={setImage}
            onReadingChange={setReadingPhoto}
          >
            <GroupMosaic
              group={{ ...group, image: image ?? group.image }}
              printers={data.printers}
            />
          </PhotoPicker>
          <label className="field">
            Group name
            <Input name="name" required defaultValue={group.name} />
          </label>
          <Button variant="outline" type="submit" disabled={readingPhoto}>
            Save changes
          </Button>
        </form>
        <div className="workspace-aside settings-sections">
          <section>
            <h2>Member printers</h2>
            {targets.map((p) => (
              <div className="list-row" key={p.id}>
                <span className="row">
                  <PrinterTile printer={p} />
                  <PrinterName printer={p} />
                </span>
                <Confirm
                  trigger={"Remove " + p.name}
                  title={"Remove " + p.name + " from " + group.name + "?"}
                  description={
                    p.members.map((id) => people[id]).join(" and ") +
                    " will lose group access through " +
                    p.name +
                    "."
                  }
                  confirm={"Remove " + p.name}
                  onConfirm={() =>
                    changeGroup({
                      printerIds: group.printerIds.filter((id) => id !== p.id),
                    })
                  }
                />
              </div>
            ))}
          </section>
          <section className="stack">
            <h2>Group invitation</h2>
            <Choice
              label="Invite lifetime"
              value={days}
              onChange={(v) => {
                setDays(v);
                setCode("");
              }}
            >
              {["60", "14", "1"].map((n) => (
                <option key={n} value={n}>
                  {n} {n === "1" ? "day" : "days"}
                </option>
              ))}
            </Choice>
            <Button
              onClick={() => {
                const id = crypto.randomUUID();
                const doc = {
                  ...invite,
                  elements: [
                    invite.elements[0],
                    {
                      type: "qr" as const,
                      href: "/group-invites/" + id,
                      label: "Join the group",
                    },
                  ],
                };
                updateReview((s) => ({
                  ...s,
                  invites: {
                    ...s.invites,
                    [id]: {
                      groupId,
                      expires: PROTOTYPE_NOW + Number(days) * day,
                    },
                  },
                }));
                submitSlip({
                  document: doc,
                  destinations: [sender.id],
                  viewer,
                  scenario,
                });
                setCode(id);
                toast.success("Group invite queued");
              }}
            >
              Print invite
            </Button>
            <Disclosure title="Preview group invite">
              <Slip document={invite} />
            </Disclosure>
            {code && (
              <ReviewLink className="text-link" href={"/group-invites/" + code}>
                Open printed invite
              </ReviewLink>
            )}
          </section>
        </div>
      </div>
    </Workspace>
  );
}
