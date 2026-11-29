"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImagePlus, ScanQrCode } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader, Workspace } from "./shell-parts";
import { Choice, Unavailable } from "./common";
import { PrinterName, PrinterTile } from "./identity";
import { ReviewLink, reviewHref, updateReview, useReview } from "./review";
import { submitSlip } from "./destination";
import { PhotoPicker } from "./photo-picker";
import { messageDocument } from "@/lib/prototype/print-document";
import { day, people, PROTOTYPE_NOW } from "@/lib/prototype/fixtures";

export function NewGroup() {
  const { viewer } = useReview();
  return <GroupEntry key={viewer} />;
}
function GroupEntry() {
  const { owned, query, mode, scenario } = useReview();
  const router = useRouter();
  const [chosenPrinter, setPrinterId] = useState("");
  const [image, setImage] = useState("");
  const [readingPhoto, setReadingPhoto] = useState(false);
  const printer = owned.find((p) => p.id === chosenPrinter) ?? owned[0];
  if (mode === "service" || scenario === "guest" || !printer)
    return <Unavailable message="Claim a printer to create or join a group." />;
  return (
    <Workspace>
      <PageHeader title="Groups" />
      <div className="content group-entry">
        <Tabs defaultValue="create">
          <TabsList aria-label="Group action">
            <TabsTrigger value="create">Create</TabsTrigger>
            <TabsTrigger value="join">Join</TabsTrigger>
          </TabsList>
          <TabsContent value="create" keepMounted>
            <form
              className="group-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (readingPhoto) return;
                const groupName = String(new FormData(event.currentTarget).get("name")).trim();
                const id = crypto.randomUUID();
                updateReview((s) => ({
                  ...s,
                  groups: [...s.groups, { id, name: groupName, image, printerIds: [printer.id] }],
                }));
                router.push(reviewHref("/groups/" + id, query));
              }}
            >
              <PhotoPicker
                label={image ? "Change group photo" : "Add group photo"}
                onPhoto={setImage}
                onReadingChange={setReadingPhoto}
              >
                {image ? (
                  <img src={image} width="52" height="52" alt="" />
                ) : (
                  <ImagePlus aria-hidden="true" />
                )}
              </PhotoPicker>
              <label className="field">
                Group name
                <Input
                  name="name"
                  autoComplete="off"
                  required
                  placeholder="Sunday supper…"
                  pattern={".*\\S.*"}
                  title="Enter a group name with at least one visible character."
                />
              </label>
              {owned.length > 1 ? (
                <Choice label="Starting printer" value={printer.id} onChange={setPrinterId}>
                  {owned.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Choice>
              ) : (
                <p className="starting-printer">
                  Starting printer{" "}
                  <span>
                    <PrinterTile printer={printer} size={20} />
                    <PrinterName printer={printer} />
                  </span>
                </p>
              )}
              <Button type="submit" disabled={readingPhoto}>
                Create group
              </Button>
            </form>
          </TabsContent>
          <TabsContent value="join">
            <div className="join-invite">
              <ScanQrCode aria-hidden="true" />
              <h2>Scan your invitation</h2>
              <p>Point your phone’s camera at the QR code on a printed group invite.</p>
              <ReviewLink className="text-link" href="/group-invites/friday-friends">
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
    submitSlip({
      document: welcome,
      destinations: [printer.id],
      viewer,
      scenario,
    });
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
    <Workspace>
      <PageHeader title={group.name} />
      <div className="content">
        <section className="stack">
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
                  updateReview((s) => ({
                    ...s,
                    pendingInvite: groupInviteCode,
                  }));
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
