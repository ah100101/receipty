"use client";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Printer as PrinterIcon, SlidersHorizontal } from "lucide-react";
import { Choice } from "./common";
import { ComposerMenu } from "./composer-menu";
import { PrinterName, PrinterTile } from "./identity";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { sendMessageAction } from "@/lib/household/message-actions";
import type { MessageAudience } from "@receipty/shared/message-audience";
import { maximumMessageCharacters, replyWindowHours } from "@receipty/shared/message-limits";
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
  const printButton = useRef<HTMLButtonElement>(null);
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
    const result = await sendMessageAction(
      groupId,
      pendingMessageId,
      body,
      audience,
      replyWindow ? { hours: replyWindow, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : null,
      photoMediaId ? { mediaId: photoMediaId, clipMediaId: null } : null,
    );
    flushSync(() => {
      setPendingMessageId("");
      if (result.outcome === "refused") setNotice(result.reason);
      else {
        setBody("");
        setPhotoMediaId(null);
      }
    });
    printButton.current?.focus();
    if (result.outcome === "refused") return;
    // The action refreshes this page. On a page of earlier slips, the sender goes to the latest ones.
    if (latestSlipsPath) router.push(latestSlipsPath);
  }

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <div className="composer-dock">
        {pendingMessageId ? (
          <SlipCountdown
            summary={copy + " · " + (label || "no printers")}
            onPrint={send}
            onStop={() => {
              // The countdown held focus, so focus goes back to the Print button that opened it.
              flushSync(() => setPendingMessageId(""));
              printButton.current?.focus();
            }}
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
                  setPhotoMediaId(await uploadPhoto(picked, "photo"));
                } catch (error) {
                  setNotice(error instanceof Error ? error.message : "This photo could not be attached.");
                } finally {
                  setUploading(false);
                }
              }}
            />
            {(photoMediaId || uploading) && (
              <div className="attachment row" aria-busy={uploading || undefined}>
                {photoMediaId && !uploading ? (
                  <img src={`/media/${photoMediaId}`} width="44" height="44" alt="Attached photo" />
                ) : (
                  <span className="placeholder attachment-placeholder" />
                )}
                <Button variant="ghost" disabled={uploading} onClick={() => setPhotoMediaId(null)}>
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
                else if (!body.trim() && !photoMediaId) setNotice("Write a slip or attach a photo.");
                else setPendingMessageId(crypto.randomUUID());
              }}
            >
              <ComposerMenu
                captureBase={`/groups/${groupId}`}
                captureQuery={fixedRecipient ? `?to=${fixedRecipient.userId}` : ""}
                onAttachPhoto={() => photoInput.current?.click()}
                photoUploading={uploading}
              />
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
              {/* A photo still uploading has no ID to send yet. */}
              <Button ref={printButton} size="icon" type="submit" aria-label={copy} title={copy} disabled={uploading}>
                <PrinterIcon aria-hidden="true" />
              </Button>
            </form>
            {notice && (
              <p className="error" role="alert">
                {notice}
              </p>
            )}
          </div>
        )}
        <DialogContent
          ref={settingsPanel}
          // Opened by touch or mouse, the panel takes focus rather than its first field, and its fields
          // show no focus ring until a key is pressed. Opened from the keyboard, the first field takes focus.
          onPointerDownCapture={(event) => {
            event.currentTarget.dataset.pointerFocus = "";
          }}
          onKeyDownCapture={(event) => {
            delete event.currentTarget.dataset.pointerFocus;
          }}
          initialFocus={(interaction) => (interaction === "keyboard" ? true : settingsPanel.current)}
          className="print-options-dialog"
          showCloseButton={false}
        >
          <DialogTitle>Print settings</DialogTitle>
          <div className="print-settings-fields">
            {fixedRecipient ? (
              <p className="fixed-recipient">
                <span>Recipient</span>
                {fixedRecipient.name}
              </p>
            ) : (
              <div>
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
                          <PrinterName name={printer.name} />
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
