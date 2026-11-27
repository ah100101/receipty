"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Choice, Confirm, Unavailable } from "./common";
import { PageHeader, Workspace } from "./shell-parts";
import { ReviewLink, updateReview } from "./review";
import { useDestination, submitSlip } from "./destination";
import { GroupMosaic, PrinterTile, PrinterName } from "./identity";
import { day, people, PROTOTYPE_NOW } from "@/lib/prototype/fixtures";
import { messageDocument } from "@/lib/prototype/print-document";
import { Slip } from "./slip";
import { toast } from "sonner";
import { readImage } from "./image-file";
export function GroupSettings({ groupId }: { groupId: string }) {
  const { group, targets, allowed, owned, data, viewer, scenario, base } = useDestination({
    groupId,
  });
  const [days, setDays] = useState("60");
  const [code, setCode] = useState("");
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
        icon={<GroupMosaic group={group} printers={data.printers} />}
        title="Group settings"
        subtitle={group.name}
        action={
          <ReviewLink className="text-link" href={base}>
            Feed
          </ReviewLink>
        }
      />
      <div className="content">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(new FormData(e.currentTarget).get("name")).trim();
            if (name) {
              changeGroup({ name });
              toast.success("Group name saved");
            }
          }}
        >
          <label className="field">
            Group name
            <Input name="name" required defaultValue={group.name} />
          </label>
          <label className="field">
            Group image
            <Input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file)
                  try {
                    changeGroup({ image: await readImage(file) });
                  } catch (error) {
                    toast.error(String(error));
                  }
              }}
            />
          </label>
          <Button variant="outline" type="submit">
            Save name
          </Button>
        </form>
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
          <details className="disclosure">
            <summary>Preview group invite</summary>
            <Slip document={invite} />
          </details>
          {code && (
            <ReviewLink className="text-link" href={"/group-invites/" + code}>
              Open printed invite
            </ReviewLink>
          )}
        </section>
      </div>
    </Workspace>
  );
}
