"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Aperture, Camera, ImagePlus, Printer as PrinterIcon, SlidersHorizontal } from "lucide-react";
import { Choice } from "@/components/printswarm/common";
import { PrinterTile } from "@/components/printswarm/identity";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { sendMessageAction } from "@/lib/household/message-actions";
import { maximumMessageCharacters, replyWindowHours, type MessageAudience } from "@/lib/household/message-limits";
import { uploadPhoto } from "./photo-file";
import { SlipCountdown } from "./slip-countdown";

type ComposerPrinter = { id: string; name: string; icon: string; color: string; memberUserIds: string[] };
type ComposerPerson = { userId: string; name: string };

/**
 * Writes a slip to a group. It goes to every printer in the group unless the sender picks some
 * printers or one person, and it can take replies on paper for a few hours. Sending starts a
 * five-second countdown the sender can stop.
 */
export function MessageComposer({
  groupId,
  groupName,
  printers,
  people,
  fixedRecipient,
  latestSlipsPath,
}: {
  groupId: string;
  groupName: string;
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
  const [photoMediaId, setPhotoMediaId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  // "everyone", "printers" or the user ID of the person addressed.
  const [recipients, setRecipients] = useState(fixedRecipient?.userId ?? "everyone");
  const [chosenPrinterIds, setChosenPrinterIds] = useState<string[]>([]);
  // 0 when the slip takes no replies.
  const [replyHours, setReplyHours] = useState(0);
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

  const replyWindow = replyWindowHours.find((hours) => hours === replyHours);
  const context = [
    label !== defaultAudience ? "To " + (label || "no printers") : "",
    replyWindow ? `Replies open for ${replyWindow} ${replyWindow === 1 ? "hour" : "hours"}` : "",
  ].filter(Boolean);

  async function send() {
    setSending(true);
    const result = await sendMessageAction(
      groupId,
      pendingMessageId,
      body,
      audience,
      replyWindow ? { hours: replyWindow, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : null,
      photoMediaId ? { mediaId: photoMediaId, clipMediaId: null } : null,
    );
    setSending(false);
    setPendingMessageId("");
    if (result.outcome === "refused") {
      setNotice(result.reason);
      return;
    }
    setBody("");
    setPhotoMediaId(null);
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
            {context.length > 0 && <p className="compose-context">{context.join(" · ")}</p>}
            <input
              ref={photoInput}
              className="sr-only"
              tabIndex={-1}
              type="file"
              accept="image/*"
              aria-label="Photo to attach"
              onChange={async (event) => {
                const picked = event.target.files?.[0];
                event.target.value = "";
                if (!picked) return;
                setNotice("");
                setUploading(true);
                try {
                  setPhotoMediaId(await uploadPhoto(picked));
                } catch (error) {
                  setNotice(error instanceof Error ? error.message : "This photo could not be attached.");
                } finally {
                  setUploading(false);
                }
              }}
            />
            {photoMediaId && (
              <div className="attachment row">
                {/* The app's own route checks who may see the photo. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/media/${photoMediaId}`} width="44" height="44" alt="Attached photo" />
                <Button variant="ghost" onClick={() => setPhotoMediaId(null)}>
                  Remove photo
                </Button>
              </div>
            )}
            <form
              className="composer"
              onSubmit={(event) => {
                event.preventDefault();
                setNotice("");
                if (!selected.length) setSettingsOpen(true);
                else if (body.trim() || photoMediaId) setPendingMessageId(crypto.randomUUID());
              }}
            >
              <Link
                className={buttonVariants({ variant: "ghost", size: "icon" })}
                href={`/groups/${groupId}/camera` + (fixedRecipient ? `?to=${fixedRecipient.userId}` : "")}
                aria-label="Open the camera"
                title="Open the camera"
              >
                <Camera aria-hidden="true" />
              </Link>
              <Link
                className={buttonVariants({ variant: "ghost", size: "icon" })}
                href={`/groups/${groupId}/booth` + (fixedRecipient ? `?to=${fixedRecipient.userId}` : "")}
                aria-label="Open the photo booth"
                title="Open the photo booth"
              >
                <Aperture aria-hidden="true" />
              </Link>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Attach a photo"
                title="Attach a photo"
                disabled={uploading}
                onClick={() => photoInput.current?.click()}
              >
                <ImagePlus aria-hidden="true" />
              </Button>
              <Textarea
                rows={1}
                name="message"
                aria-label="Slip text"
                maxLength={maximumMessageCharacters}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder={label === defaultAudience ? "Write to " + label + "…" : "Write a slip…"}
              />
              <DialogTrigger
                render={<Button type="button" variant="ghost" size="icon" aria-label="Print settings" title="Print settings" />}
              >
                <SlidersHorizontal aria-hidden="true" />
              </DialogTrigger>
              <Button size="icon" type="submit" aria-label={copy} title={copy} disabled={uploading || (!body.trim() && !photoMediaId)}>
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
            {fixedRecipient ? (
              <p className="fixed-recipient">
                <span>Recipient</span>
                {fixedRecipient.name}
              </p>
            ) : (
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
            )}
            <Choice label="Reply window" value={String(replyHours)} onChange={(value) => setReplyHours(Number(value))}>
              <option value="0">Off</option>
              {replyWindowHours.map((hours) => (
                <option key={hours} value={hours}>
                  {hours} {hours === 1 ? "hour" : "hours"}
                </option>
              ))}
            </Choice>
          </div>
          <DialogClose render={<Button disabled={!selected.length} />}>Done</DialogClose>
        </DialogContent>
      </div>
    </Dialog>
  );
}
