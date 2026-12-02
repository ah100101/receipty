"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ImagePlus, ScanQrCode } from "lucide-react";
import { Choice, Confirm } from "./common";
import { Disclosure } from "./disclosure";
import { GroupMosaic, PrinterTile } from "./identity";
import { uploadPhoto } from "./photo-file";
import { PhotoPicker } from "./photo-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  createGroupAction,
  joinGroupAction,
  printGroupInviteAction,
  removeGroupPrinterAction,
  saveGroupNameAndPhotoAction,
} from "@/lib/household/group-actions";
import { useOperation } from "./household-controls";

type PrinterSummary = { id: string; name: string; icon: string; color: string };

function namesJoined(names: string[]) {
  return names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : (names[0] ?? "");
}

/** Start a group with one of your printers, or learn how to join one from its printed invite. */
export function GroupEntry({ printers }: { printers: PrinterSummary[] }) {
  const { pending, run, feedback } = useOperation();
  const [printerId, setPrinterId] = useState(printers[0].id);
  const [name, setName] = useState("");
  const [photoMediaId, setPhotoMediaId] = useState<string | null>(null);
  const printer = printers.find((candidate) => candidate.id === printerId)!;
  return (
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
            run(async () => {
              await createGroupAction(printerId, name, photoMediaId);
              // A new group opens, so reaching this line means it could not be made.
              throw new Error("Could not create this group.");
            });
          }}
        >
          <PhotoPicker
            label={photoMediaId ? "Change group photo" : "Add group photo"}
            disabled={pending}
            onFile={(photo) => run(async () => setPhotoMediaId(await uploadPhoto(photo, "group")))}
          >
            {photoMediaId ? <img src={`/media/${photoMediaId}`} width="52" height="52" alt="" /> : <ImagePlus aria-hidden="true" />}
          </PhotoPicker>
          <label className="field">
            Group name
            <Input
              name="name"
              autoComplete="off"
              required
              maxLength={60}
              placeholder="Sunday supper…"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {printers.length > 1 ? (
            <Choice label="Starting printer" value={printerId} onChange={setPrinterId}>
              {printers.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name}
                </option>
              ))}
            </Choice>
          ) : (
            <p className="starting-printer">
              Starting printer{" "}
              <span>
                <PrinterTile printer={printer} size={20} />
                <span className="font-printer">{printer.name}</span>
              </span>
            </p>
          )}
          <Button type="submit" disabled={pending || !name.trim()}>
            Create group
          </Button>
          {feedback}
        </form>
      </TabsContent>
      <TabsContent value="join">
        <div className="join-invite">
          <ScanQrCode aria-hidden="true" />
          <h2>Scan your invitation</h2>
          <p>Point your phone’s camera at the QR code on a printed group invite.</p>
        </div>
      </TabsContent>
    </Tabs>
  );
}

/** The group's name and photo. A chosen photo is stored at once and becomes the group's when saved. */
export function GroupNameAndPhotoForm({
  groupId,
  name,
  photoMediaId,
  printerColors,
}: {
  groupId: string;
  name: string;
  photoMediaId: string | null;
  printerColors: string[];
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
          if (!(await saveGroupNameAndPhotoAction(groupId, draftName, chosenPhotoMediaId)))
            throw new Error("Could not save this group.");
          setChosenPhotoMediaId(null);
          setSaved(true);
        });
      }}
    >
      <PhotoPicker
        label="Change group photo"
        disabled={pending}
        onFile={(photo) =>
          run(async () => {
            setSaved(false);
            setChosenPhotoMediaId(await uploadPhoto(photo, "group"));
          })
        }
      >
        <GroupMosaic printerColors={printerColors} photoMediaId={chosenPhotoMediaId ?? photoMediaId} />
      </PhotoPicker>
      <label className="field">
        Group name
        <Input name="name" required maxLength={60} value={draftName} onChange={(event) => setDraftName(event.target.value)} />
      </label>
      <Button variant="outline" type="submit" disabled={pending || !draftName.trim() || !changed}>
        Save changes
      </Button>
      {saved && (
        <p className="text-meta" role="status">
          Group updated
        </p>
      )}
      {feedback}
    </form>
  );
}

/** Every member can remove any printer, their own included. */
export function GroupPrinterList({
  groupId,
  groupName,
  printers,
}: {
  groupId: string;
  groupName: string;
  printers: (PrinterSummary & { memberNames: string[] })[];
}) {
  const { run, feedback } = useOperation();
  return (
    <div>
      {printers.map((printer) => (
        <div className="list-row" key={printer.id}>
          <span className="row">
            <PrinterTile printer={printer} />
            <span className="font-printer">{printer.name}</span>
          </span>
          <Confirm
            trigger={"Remove " + printer.name}
            title={`Remove ${printer.name} from ${groupName}?`}
            description={`${namesJoined(printer.memberNames)} will lose group access through ${printer.name}.`}
            confirm={"Remove " + printer.name}
            onConfirm={() =>
              run(async () => {
                if (!(await removeGroupPrinterAction(groupId, printer.id)))
                  throw new Error("This printer is no longer in the group.");
              })
            }
          />
        </div>
      ))}
      {feedback}
    </div>
  );
}

/** Prints a reusable invitation on one of the person's own printers in the group. */
export function GroupInviteControls({
  groupId,
  ownPrinters,
  previews,
}: {
  groupId: string;
  ownPrinters: PrinterSummary[];
  /** The invite slip as it would print, drawn on the server, by printer id and then lifetime in days. */
  previews: Record<string, Record<string, ReactNode>>;
}) {
  const { pending, run, feedback } = useOperation();
  const [days, setDays] = useState("60");
  const [printerId, setPrinterId] = useState(ownPrinters[0].id);
  const [queued, setQueued] = useState(false);
  return (
    <div className="stack">
      <Choice
        label="Invite lifetime"
        value={days}
        onChange={(value) => {
          setDays(value);
          setQueued(false);
        }}
      >
        {["60", "14", "1"].map((count) => (
          <option key={count} value={count}>
            {count} {count === "1" ? "day" : "days"}
          </option>
        ))}
      </Choice>
      {ownPrinters.length > 1 && (
        <Choice label="Print on" value={printerId} onChange={setPrinterId}>
          {ownPrinters.map((printer) => (
            <option key={printer.id} value={printer.id}>
              {printer.name}
            </option>
          ))}
        </Choice>
      )}
      <div>
        <Button
          disabled={pending}
          onClick={() =>
            run(async () => {
              setQueued(false);
              if (!(await printGroupInviteAction(groupId, printerId, Number(days))))
                throw new Error("Could not print this invite.");
              setQueued(true);
            })
          }
        >
          Print invite
        </Button>
      </div>
      {queued && (
        <p className="text-meta" role="status">
          Group invite queued. Anyone who scans it within {days} {days === "1" ? "day" : "days"} can add their printer.
        </p>
      )}
      {feedback}
      <Disclosure title="Preview group invite">{previews[printerId][days]}</Disclosure>
    </div>
  );
}

/** Adds one of the person's printers to the group on a printed invite. The slip's secret is in the address fragment. */
export function GroupJoinForm({
  inviteId,
  groupId,
  groupName,
  printers,
}: {
  inviteId: string;
  groupId: string;
  groupName: string;
  printers: (PrinterSummary & { memberNames: string[]; inGroup: boolean })[];
}) {
  const { pending, run, feedback } = useOperation();
  const [printerId, setPrinterId] = useState(printers[0].id);
  const printer = printers.find((candidate) => candidate.id === printerId)!;
  return (
    <div className="stack">
      <Choice label="Printer to join" value={printerId} onChange={setPrinterId}>
        {printers.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.name}
          </option>
        ))}
      </Choice>
      <p>
        {printer.inGroup
          ? printer.name + " is already a member."
          : `${namesJoined(printer.memberNames)} will join through ${printer.name}.`}
      </p>
      {printer.inGroup ? (
        <Link className="button primary" href={"/groups/" + groupId}>
          Open group
        </Link>
      ) : (
        <div>
          <Button
            disabled={pending}
            onClick={() =>
              run(async () => {
                const secret = window.location.hash.slice(1);
                if (!/^[\w-]{43}$/.test(secret)) throw new Error("Scan the complete QR code on the invite.");
                await joinGroupAction(inviteId, secret, printerId);
                // Joining opens the group, so reaching this line means the invite was refused.
                throw new Error("This invite can no longer be used.");
              })
            }
          >
            Join {groupName}
          </Button>
        </div>
      )}
      {feedback}
    </div>
  );
}
