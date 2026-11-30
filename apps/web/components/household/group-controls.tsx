"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ScanQrCode } from "lucide-react";
import { Choice, Confirm } from "@/components/printswarm/common";
import { PrinterTile } from "@/components/printswarm/identity";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  createGroupAction,
  joinGroupAction,
  printGroupInviteAction,
  removeGroupPrinterAction,
  renameGroupAction,
} from "@/lib/household/group-actions";
import { useOperation } from "./household-controls";

type PrinterSummary = { id: string; name: string; icon: string; color: string };

function namesJoined(names: string[]) {
  return names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : (names[0] ?? "");
}

/** Start a group with one of your printers, or learn how to join one from its printed invite. */
export function GroupEntry({ printers }: { printers: PrinterSummary[] }) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [printerId, setPrinterId] = useState(printers[0].id);
  const [name, setName] = useState("");
  const printer = printers.find((candidate) => candidate.id === printerId)!;
  return (
    <div className="group-entry">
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
                const groupId = await createGroupAction(printerId, name);
                if (!groupId) throw new Error("Could not create this group.");
                router.push("/groups/" + groupId);
              });
            }}
          >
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
    </div>
  );
}

export function GroupNameForm({ groupId, name }: { groupId: string; name: string }) {
  const router = useRouter();
  const { pending, run, feedback } = useOperation();
  const [value, setValue] = useState(name);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        run(async () => {
          setSaved(false);
          if (!(await renameGroupAction(groupId, value))) throw new Error("Could not save this group.");
          setSaved(true);
          router.refresh();
        });
      }}
    >
      <label className="field">
        Group name
        <Input name="name" required maxLength={60} value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      <Button variant="outline" type="submit" disabled={pending || !value.trim() || value.trim() === name}>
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
  const router = useRouter();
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
                router.refresh();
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
export function GroupInviteControls({ groupId, ownPrinters }: { groupId: string; ownPrinters: PrinterSummary[] }) {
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
  const router = useRouter();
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
                const result = await joinGroupAction(inviteId, secret, printerId);
                if (result.outcome === "refused") throw new Error("This invite can no longer be used.");
                router.push("/groups/" + result.groupId);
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
