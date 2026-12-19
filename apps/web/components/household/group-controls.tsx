"use client";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ImagePlus, ScanQrCode } from "lucide-react";
import { Choice, Confirm, StatusLine } from "./common";
import { Disclosure } from "./disclosure";
import { GroupMosaic, PrinterName, PrinterTile } from "./identity";
import { uploadPhoto } from "./photo-file";
import { PhotoPicker } from "./photo-picker";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  createGroupAction,
  joinGroupAction,
  printGroupInviteAction,
  removeGroupPrinterAction,
  saveGroupNameAndPhotoAction,
} from "@/lib/household/group-actions";
import { groupInviteLifetimeDays, maximumGroupNameCharacters } from "@/lib/household/group-limits";
import { useOperation } from "./use-operation";
import { hasRandomSecretShape } from "@/lib/random-secret-shape";

type PrinterSummary = { id: string; name: string; icon: string; color: string };

function namesJoined(names: string[]) {
  return names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : (names[0] ?? "");
}

/** Start a group with one of your printers, or learn how to join one from its printed invite. */
export function GroupEntry({ printers }: { printers: PrinterSummary[] }) {
  const photoUpload = useOperation();
  const nameField = useRef<HTMLInputElement>(null);
  const create = useOperation(nameField);
  const [printerId, setPrinterId] = useState(printers[0]?.id ?? "");
  const [name, setName] = useState("");
  const [photoMediaId, setPhotoMediaId] = useState<string | null>(null);
  const printer = printers.find((candidate) => candidate.id === printerId) ?? printers[0];
  const selectedPrinterId = printer?.id ?? "";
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
            create.run(async () => {
              if (!name.trim()) throw new Error("Name the group.");
              // A new group opens, so an answer here is the reason it could not be made.
              const refusal = await createGroupAction(selectedPrinterId, name, photoMediaId);
              throw new Error(refusal.reason);
            });
          }}
        >
          <PhotoPicker
            label={photoMediaId ? "Change group photo" : "Add group photo"}
            pending={photoUpload.pending}
            disabled={create.pending}
            onFile={(photo) => photoUpload.run(async () => setPhotoMediaId(await uploadPhoto(photo, "group")))}
          >
            {photoMediaId ? <img src={`/media/${photoMediaId}`} width="52" height="52" alt="" /> : <ImagePlus aria-hidden="true" />}
          </PhotoPicker>
          <label className="field">
            Group name
            <Input
              ref={nameField}
              name="groupName"
              autoComplete="off"
              required
              aria-invalid={create.error ? true : undefined}
              aria-describedby={create.error ? create.errorId : undefined}
              maxLength={maximumGroupNameCharacters}
              placeholder="Sunday supper…"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          {printers.length > 1 ? (
            <Choice label="Starting printer" value={selectedPrinterId} onChange={setPrinterId}>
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
                <PrinterName name={printer.name} />
              </span>
            </p>
          )}
          <Button type="submit" pending={create.pending} disabled={photoUpload.pending}>
            Create group
          </Button>
          {photoUpload.feedback}
          {create.feedback}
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
          if (!draftName.trim()) throw new Error("Name the group.");
          const refusal = await saveGroupNameAndPhotoAction(groupId, draftName, chosenPhotoMediaId);
          if (refusal) throw new Error(refusal.reason);
          setChosenPhotoMediaId(null);
          setSaved(true);
        });
      }}
    >
      <PhotoPicker
        label="Change group photo"
        pending={photoUpload.pending}
        disabled={save.pending}
        onFile={(photo) =>
          photoUpload.run(async () => {
            setSaved(false);
            setChosenPhotoMediaId(await uploadPhoto(photo, "group"));
          })
        }
      >
        <GroupMosaic printerColors={printerColors} photoMediaId={chosenPhotoMediaId ?? photoMediaId} />
      </PhotoPicker>
      <label className="field">
        Group name
        <Input
          ref={nameField}
          name="groupName"
          autoComplete="off"
          required
          aria-invalid={save.error ? true : undefined}
          aria-describedby={save.error ? save.errorId : undefined}
          maxLength={maximumGroupNameCharacters}
          value={draftName}
          onChange={(event) => setDraftName(event.target.value)}
        />
      </label>
      {/* A photo still uploading has no ID to save yet. */}
      <Button variant="outline" type="submit" pending={save.pending} disabled={photoUpload.pending}>
        Save changes
      </Button>
      <StatusLine message={saved ? "Group updated" : ""} />
      {photoUpload.feedback}
      {save.feedback}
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
  return (
    <div>
      {printers.map((printer) => (
        <GroupPrinterRow key={printer.id} groupId={groupId} groupName={groupName} printer={printer} />
      ))}
    </div>
  );
}

function GroupPrinterRow({
  groupId,
  groupName,
  printer,
}: {
  groupId: string;
  groupName: string;
  printer: PrinterSummary & { memberNames: string[] };
}) {
  const { pending, run, feedback } = useOperation();
  return (
    <>
      <div className="list-row">
        <span className="row">
          <PrinterTile printer={printer} />
          <PrinterName name={printer.name} />
        </span>
        <Confirm
          trigger={"Remove " + printer.name}
          title={`Remove ${printer.name} from ${groupName}?`}
          description={`${namesJoined(printer.memberNames)} will lose group access through ${printer.name}.`}
          confirm={"Remove " + printer.name}
          pending={pending}
          onConfirm={() =>
            run(async () => {
              if (!(await removeGroupPrinterAction(groupId, printer.id)))
                throw new Error("This printer is no longer in the group. Reload the page to see the group’s printers.");
            })
          }
        />
      </div>
      {feedback}
    </>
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
  // The previews are keyed by the lifetime as text, as the select gives it.
  const [days, setDays] = useState(String(groupInviteLifetimeDays[0]));
  const [printerId, setPrinterId] = useState(ownPrinters[0]?.id ?? "");
  const [queued, setQueued] = useState(false);
  if (!ownPrinters.length) return null;
  const selectedPrinterId = ownPrinters.some((candidate) => candidate.id === printerId)
    ? printerId
    : ownPrinters[0].id;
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
        {groupInviteLifetimeDays.map((count) => (
          <option key={count} value={count}>
            {count} {count === 1 ? "day" : "days"}
          </option>
        ))}
      </Choice>
      {ownPrinters.length > 1 && (
        <Choice
          label="Print on"
          value={selectedPrinterId}
          onChange={(value) => {
            setPrinterId(value);
            setQueued(false);
          }}
        >
          {ownPrinters.map((printer) => (
            <option key={printer.id} value={printer.id}>
              {printer.name}
            </option>
          ))}
        </Choice>
      )}
      <Button
        pending={pending}
        onClick={() =>
          run(async () => {
            setQueued(false);
            if (!(await printGroupInviteAction(groupId, selectedPrinterId, Number(days))))
              throw new Error("That printer is no longer in the group, or you are no longer at it. Reload the page to choose again.");
            setQueued(true);
          })
        }
      >
        Print invite
      </Button>
      <StatusLine
        message={
          queued
            ? `Group invite queued. Anyone who scans it within ${days} ${days === "1" ? "day" : "days"} can add their printer.`
            : ""
        }
      />
      {feedback}
      <Disclosure title="Preview group invite">{previews[selectedPrinterId]?.[days]}</Disclosure>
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
  const [printerId, setPrinterId] = useState(printers[0]?.id ?? "");
  const printer = printers.find((candidate) => candidate.id === printerId) ?? printers[0];
  const selectedPrinterId = printer?.id ?? "";
  return (
    <div className="stack">
      <Choice label="Printer to join" value={selectedPrinterId} onChange={setPrinterId}>
        {printers.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.name}
          </option>
        ))}
      </Choice>
      <p>
        {printer.inGroup ? (
          <>
            <PrinterName name={printer.name} /> is already a member.
          </>
        ) : (
          <>
            {namesJoined(printer.memberNames)} will join through <PrinterName name={printer.name} />.
          </>
        )}
      </p>
      {printer.inGroup ? (
        <Link className={buttonVariants({ variant: "default" })} href={"/groups/" + groupId}>
          Open group
        </Link>
      ) : (
        <Button
          pending={pending}
          onClick={() =>
            run(async () => {
              const secret = window.location.hash.slice(1);
              if (!hasRandomSecretShape(secret)) throw new Error("Scan the complete QR code on the invite.");
              const refusal = await joinGroupAction(inviteId, secret, selectedPrinterId);
              if (refusal?.reason === "session_expired")
                throw new Error("Your sign-in expired. Reload the page and sign in again.");
              if (refusal?.reason === "invalid_code") throw new Error("Scan the complete QR code on the invite.");
              if (refusal?.reason === "printer_unavailable")
                throw new Error("You no longer have access to that printer. Reload the page to choose again.");
              throw new Error("This invite has expired. Ask someone in the group to print a new one.");
            })
          }
        >
          Join {groupName}
        </Button>
      )}
      {feedback}
    </div>
  );
}
