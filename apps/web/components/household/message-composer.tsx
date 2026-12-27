"use client";
import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, Printer as PrinterIcon, SlidersHorizontal } from "lucide-react";
import { Choice } from "./common";
import { ComposerMenu } from "./composer-menu";
import { PrinterName, PrinterTile } from "./identity";
import { useNotifyAllowanceExhausted } from "./monthly-allowance";
import { VoiceComposer, groupMessageMaximumVoiceRecordingMilliseconds, useVoiceInput } from "./voice-recorder";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { AllowanceSnapshot } from "@/lib/agent/usage";
import { sendMessageAction } from "@/lib/household/message-actions";
import type { MessageAudience } from "@receipty/shared/message-audience";
import { defaultReplyWindowHours, maximumMessageCharacters, replyWindowHours } from "@receipty/shared/message-limits";
import { uploadPhoto } from "./photo-file";

type ComposerPrinter = { id: string; name: string; icon: string; color: string; memberUserIds: string[] };
type ComposerPerson = { userId: string; name: string };
type ComposerVoiceFunding = {
  userId: string;
  printerId: string;
  printerName: string;
  allowance: AllowanceSnapshot;
};

export function MessageComposer({
  groupId,
  groupName,
  printers,
  people,
  fixedRecipient,
  latestSlipsPath,
  voice,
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
  /** The sender's initiating printer in this group, which funds voice transcription. */
  voice: ComposerVoiceFunding;
}) {
  const router = useRouter();
  const settingsPanel = useRef<HTMLDivElement>(null);
  const bodyField = useRef<HTMLTextAreaElement>(null);
  const [body, setBody] = useState("");
  const [photoMediaId, setPhotoMediaId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const [recipients, setRecipients] = useState(fixedRecipient?.userId ?? "everyone");
  const [chosenPrinterIds, setChosenPrinterIds] = useState<string[]>([]);
  const [replyHours, setReplyHours] = useState<number>(defaultReplyWindowHours);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const allowanceBaseKey = `${voice.allowance.spentUsd}:${voice.allowance.exhausted}:${voice.allowance.renewsAt}`;
  const [overrideAllowance, setOverrideAllowance] = useState<{
    baseKey: string;
    allowance: AllowanceSnapshot;
  } | null>(null);
  const liveAllowance = overrideAllowance?.baseKey === allowanceBaseKey ? overrideAllowance.allowance : voice.allowance;

  useNotifyAllowanceExhausted({
    userId: voice.userId,
    printerId: voice.printerId,
    printerName: voice.printerName,
    exhausted: liveAllowance.exhausted,
    renewsAt: liveAllowance.renewsAt,
  });

  const applyLiveAllowance = useCallback(
    (nextAllowance: AllowanceSnapshot) => {
      setOverrideAllowance({ baseKey: allowanceBaseKey, allowance: nextAllowance });
      if (!liveAllowance.exhausted && nextAllowance.exhausted) {
        router.refresh();
      }
    },
    [allowanceBaseKey, liveAllowance.exhausted, router],
  );

  const markAllowanceExhausted = useCallback(
    (nextAllowance?: AllowanceSnapshot) => {
      applyLiveAllowance(
        nextAllowance ?? {
          ...liveAllowance,
          spentUsd: Math.max(liveAllowance.spentUsd, liveAllowance.allowanceUsd),
          exhausted: true,
        },
      );
    },
    [applyLiveAllowance, liveAllowance],
  );

  const focusBodyAtEnd = useCallback(() => {
    window.requestAnimationFrame(() => {
      const messageTextarea = bodyField.current;
      if (!messageTextarea) return;
      messageTextarea.focus();
      messageTextarea.setSelectionRange(messageTextarea.value.length, messageTextarea.value.length);
    });
  }, []);

  const handleVoiceTranscript = useCallback(
    (transcript: string) => {
      setNotice("");
      setBody(transcript);
      focusBodyAtEnd();
    },
    [focusBodyAtEnd],
  );

  const voiceInput = useVoiceInput({
    printerId: voice.printerId,
    maximumRecordingMilliseconds: groupMessageMaximumVoiceRecordingMilliseconds,
    onTranscript: handleVoiceTranscript,
    onError: setNotice,
    onAllowanceChange: applyLiveAllowance,
    onExhausted: markAllowanceExhausted,
    onRestoreFocus: focusBodyAtEnd,
  });

  const person = fixedRecipient ?? people.find((candidate) => candidate.userId === recipients);
  const selected = person
    ? printers.filter((printer) => printer.memberUserIds.includes(person.userId))
    : recipients === "printers"
      ? printers.filter((printer) => chosenPrinterIds.includes(printer.id))
      : printers;
  const label = person ? person.name : recipients === "printers" ? selected.map((printer) => printer.name).join(", ") : groupName;
  const defaultAudience = fixedRecipient?.name ?? groupName;
  const copy = "Print " + selected.length + (selected.length === 1 ? " receipt" : " receipts");
  const audience: MessageAudience = person
    ? { kind: "person", userId: person.userId }
    : recipients === "printers"
      ? { kind: "printers", printerIds: chosenPrinterIds }
      : { kind: "everyone" };

  const replyWindow = replyWindowHours.find((hours) => hours === replyHours);
  const replyContext =
    replyHours === defaultReplyWindowHours
      ? ""
      : replyWindow
        ? `Replies open for ${replyWindow} ${replyWindow === 1 ? "hour" : "hours"}`
        : "Replies off";
  const context = [label !== defaultAudience ? "To " + (label || "no printers") : "", replyContext].filter(Boolean);

  const trimmedBodyLength = body.trim().length;
  const overCharacterLimit = Math.max(0, trimmedBodyLength - maximumMessageCharacters);
  const canUseVoice = voiceInput.supported && !liveAllowance.exhausted;
  const showVoiceTrigger = canUseVoice && !trimmedBodyLength && !photoMediaId && !uploading && !sending;
  const showDictateCaption = canUseVoice && !trimmedBodyLength && Boolean(photoMediaId) && !uploading && !sending;
  const statusNotice =
    overCharacterLimit > 0
      ? `${overCharacterLimit} ${overCharacterLimit === 1 ? "character" : "characters"} over the limit. Shorten your receipt to print.`
      : notice;

  async function send() {
    setSending(true);
    try {
      const result = await sendMessageAction(
        groupId,
        crypto.randomUUID(),
        body,
        audience,
        replyWindow ? { hours: replyWindow, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } : null,
        photoMediaId ? { mediaId: photoMediaId, clipMediaId: null } : null,
      );
      if (result.outcome === "refused") {
        setNotice(result.reason);
        return;
      }
      setBody("");
      setPhotoMediaId(null);
      if (latestSlipsPath) router.push(latestSlipsPath);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "This receipt could not be printed. Try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      <div className="composer-dock">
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
              <Button variant="ghost" disabled={uploading || sending || voiceInput.busy} onClick={() => setPhotoMediaId(null)}>
                Remove photo
              </Button>
            </div>
          )}
          <form
            className="composer"
            noValidate
            data-voice-active={voiceInput.active || undefined}
            data-voice-state={voiceInput.active ? voiceInput.phase : undefined}
            onSubmit={(event) => {
              event.preventDefault();
              if (voiceInput.busy) return;
              setNotice("");
              if (!selected.length) setSettingsOpen(true);
              else if (overCharacterLimit > 0) bodyField.current?.focus();
              else if (!body.trim() && !photoMediaId) setNotice("Write a receipt or attach a photo.");
              else void send();
            }}
          >
            {voiceInput.phase === "recording" || voiceInput.phase === "transcribing" ? (
              <VoiceComposer
                phase={voiceInput.phase}
                elapsedSeconds={voiceInput.elapsedSeconds}
                deadlineWarningSeconds={voiceInput.deadlineWarningSeconds}
                analyserRef={voiceInput.analyserRef}
                waveformSamplesRef={voiceInput.waveformSamplesRef}
                onCancel={() => voiceInput.cancel(true)}
                onConfirm={voiceInput.stopAndTranscribe}
              />
            ) : (
              <>
                <ComposerMenu
                  captureBase={`/groups/${groupId}`}
                  captureQuery={fixedRecipient ? `?to=${fixedRecipient.userId}` : ""}
                  onAttachPhoto={() => photoInput.current?.click()}
                  onDictateCaption={showDictateCaption ? voiceInput.startRecording : undefined}
                  photoUploading={uploading}
                  disabled={sending || voiceInput.starting}
                />
                <Textarea
                  ref={bodyField}
                  rows={1}
                  name="message"
                  aria-label="Receipt text"
                  aria-invalid={overCharacterLimit > 0 || undefined}
                  maxLength={maximumMessageCharacters}
                  value={body}
                  disabled={sending || voiceInput.starting}
                  onChange={(event) => setBody(event.target.value)}
                  placeholder={label === defaultAudience ? "Write to " + label + "…" : "Write a receipt…"}
                />
                <DialogTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={sending || voiceInput.starting}
                      aria-label="Print settings"
                      title="Print settings"
                    />
                  }
                >
                  <SlidersHorizontal aria-hidden="true" />
                </DialogTrigger>
                {showVoiceTrigger ? (
                  <Button
                    size="icon"
                    type="button"
                    aria-label="Voice input"
                    title="Voice input"
                    pending={voiceInput.starting}
                    onClick={voiceInput.startRecording}
                  >
                    <Mic aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    type="submit"
                    aria-label={copy}
                    title={copy}
                    pending={sending}
                    disabled={uploading || voiceInput.starting || overCharacterLimit > 0}
                  >
                    <PrinterIcon aria-hidden="true" />
                  </Button>
                )}
              </>
            )}
          </form>
          {statusNotice && (
            <p className="error" role="alert">
              {statusNotice}
            </p>
          )}
        </div>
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
