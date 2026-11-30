"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Printer as PrinterIcon, SlidersHorizontal } from "lucide-react";
import { Choice } from "@/components/printswarm/common";
import { PrinterTile } from "@/components/printswarm/identity";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { sendMessageAction } from "@/lib/household/message-actions";
import type { MessageAudience } from "@/lib/household/messages";
import { SlipCountdown } from "./slip-countdown";

type ComposerPrinter = { id: string; name: string; icon: string; color: string; memberUserIds: string[] };
type ComposerPerson = { userId: string; name: string };

/**
 * Writes a slip to a group. It goes to every printer in the group unless the sender picks some
 * printers or one person. Sending starts a five-second countdown the sender can stop.
 */
export function MessageComposer({
  groupId,
  groupName,
  printers,
  people,
  fixedRecipient,
  maximumCharacters,
  latestSlipsPath,
}: {
  groupId: string;
  groupName: string;
  maximumCharacters: number;
  /** Set while the page shows earlier slips. A send goes there, so the sender sees the new slip. */
  latestSlipsPath?: string;
  printers: ComposerPrinter[];
  /** The other people in the group, who can be addressed by name. */
  people: ComposerPerson[];
  /** On a person's page every slip goes to that person. */
  fixedRecipient?: ComposerPerson;
}) {
  const router = useRouter();
  const settingsPanel = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState("");
  // "everyone", "printers" or the user ID of the person addressed.
  const [recipients, setRecipients] = useState(fixedRecipient?.userId ?? "everyone");
  const [chosenPrinterIds, setChosenPrinterIds] = useState<string[]>([]);
  const [pendingMessageId, setPendingMessageId] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const person = fixedRecipient ?? people.find((candidate) => candidate.userId === recipients);
  const selected = person
    ? printers.filter((printer) => printer.memberUserIds.includes(person.userId))
    : recipients === "printers"
      ? printers.filter((printer) => chosenPrinterIds.includes(printer.id))
      : printers;
  const label = person ? person.name : recipients === "printers" ? selected.map((printer) => printer.name).join(", ") : groupName;
  const defaultAudience = fixedRecipient?.name ?? groupName;
  const copy = "Print " + selected.length + (selected.length === 1 ? " slip" : " slips");
  const audience: MessageAudience = person
    ? { kind: "person", userId: person.userId }
    : recipients === "printers"
      ? { kind: "printers", printerIds: chosenPrinterIds }
      : { kind: "everyone" };

  async function send() {
    setSending(true);
    const result = await sendMessageAction(groupId, pendingMessageId, body, audience);
    setSending(false);
    setPendingMessageId("");
    if (result.outcome === "refused") {
      setNotice(result.reason);
      return;
    }
    setBody("");
    if (latestSlipsPath) router.push(latestSlipsPath);
    else router.refresh();
  }

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <div className="composer-dock">
        {pendingMessageId ? (
          <SlipCountdown
            summary={copy + " · " + (label || "no printers")}
            disabled={sending}
            onPrint={send}
            onStop={() => setPendingMessageId("")}
          />
        ) : (
          <div>
            {label !== defaultAudience && <p className="compose-context">To {label || "no printers"}</p>}
            <form
              className="composer"
              onSubmit={(event) => {
                event.preventDefault();
                setNotice("");
                if (!selected.length) setSettingsOpen(true);
                else if (body.trim()) setPendingMessageId(crypto.randomUUID());
              }}
            >
              <Textarea
                rows={1}
                name="message"
                aria-label="Slip text"
                maxLength={maximumCharacters}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder={label === defaultAudience ? "Write to " + label + "…" : "Write a slip…"}
              />
              {!fixedRecipient && (
                <DialogTrigger
                  render={<Button type="button" variant="ghost" size="icon" aria-label="Print settings" title="Print settings" />}
                >
                  <SlidersHorizontal aria-hidden="true" />
                </DialogTrigger>
              )}
              <Button size="icon" type="submit" aria-label={copy} title={copy} disabled={!body.trim()}>
                <PrinterIcon />
              </Button>
            </form>
            {notice && (
              <p className="error" role="alert">
                {notice}
              </p>
            )}
          </div>
        )}
        <DialogContent ref={settingsPanel} className="print-options-dialog" showCloseButton={false}>
          <DialogTitle>Print settings</DialogTitle>
          <div className="print-settings-fields">
            <div className="recipient-picker">
              <Choice label="Recipients" value={recipients} onChange={setRecipients}>
                <option value="everyone">Everyone in {groupName}</option>
                <option value="printers">Choose printers…</option>
                {people.length > 0 && (
                  <optgroup label="People">
                    {people.map((candidate) => (
                      <option key={candidate.userId} value={candidate.userId}>
                        {candidate.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </Choice>
              {recipients === "printers" && (
                <fieldset className="printer-checklist">
                  <legend className="sr-only">Choose printers</legend>
                  {printers.map((printer) => (
                    <label key={printer.id}>
                      <PrinterTile printer={printer} />
                      <span>
                        <span className="font-printer">{printer.name}</span>
                      </span>
                      <input
                        type="checkbox"
                        aria-label={printer.name}
                        checked={chosenPrinterIds.includes(printer.id)}
                        onChange={(event) =>
                          setChosenPrinterIds((current) =>
                            event.target.checked ? [...current, printer.id] : current.filter((id) => id !== printer.id),
                          )
                        }
                      />
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          </div>
          <DialogClose render={<Button disabled={!selected.length} />}>Done</DialogClose>
        </DialogContent>
      </div>
    </Dialog>
  );
}
