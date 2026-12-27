"use client";
import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, Printer as PrinterIcon, SlidersHorizontal } from "lucide-react";
import { ComposerMenu } from "./composer-menu";
import {
  GroupRecipientFields,
  resolveGroupRecipientSelection,
  type GroupRecipientPerson,
  type GroupRecipientPrinter,
} from "./group-recipient-fields";
import { useNotifyAllowanceExhausted } from "./monthly-allowance";
import { VoiceComposer, groupMessageMaximumVoiceRecordingMilliseconds, useVoiceInput } from "./voice-recorder";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { AllowanceSnapshot } from "@/lib/agent/usage";
import { sendMessageAction } from "@/lib/household/message-actions";
import { maximumMessageCharacters } from "@/lib/household/message-limits";
import { uploadPhoto } from "./photo-file";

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
  initialPrinterTarget,
  latestSlipsPath,
  voice,
}: {
  groupId: string;
  groupName: string;
  /** Set while the page shows earlier slips. A send goes there, so the sender sees the new slip. */
  latestSlipsPath?: string;
  printers: GroupRecipientPrinter[];
  /** The other people in the group, who can be addressed by name. */
  people: GroupRecipientPerson[];
  /** On a person's page every slip goes to that person. */
  fixedRecipient?: GroupRecipientPerson;
  /** Set when opened from a reply QR (`?toPrinter=`). Keeps printer targeting even if a printer later leaves. */
  initialPrinterTarget?: { key: string; printerIds: string[] };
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
  const targetKey = fixedRecipient ? `person:${fixedRecipient.userId}` : (initialPrinterTarget?.key ?? "everyone");
  const [syncedTargetKey, setSyncedTargetKey] = useState(targetKey);
  const [recipients, setRecipients] = useState(
    fixedRecipient?.userId ?? (initialPrinterTarget ? "printers" : "everyone"),
  );
  const [chosenPrinterIds, setChosenPrinterIds] = useState<string[]>(() =>
    initialPrinterTarget ? initialPrinterTarget.printerIds : [],
  );
  // Sync recipient selection only when the URL target itself changes (e.g. sidebar click or new QR scan),
  // preserving draft text, attachments, and selection during 5-second feed refreshes.
  if (syncedTargetKey !== targetKey) {
    setSyncedTargetKey(targetKey);
    setRecipients(fixedRecipient?.userId ?? (initialPrinterTarget ? "printers" : "everyone"));
    setChosenPrinterIds(initialPrinterTarget ? initialPrinterTarget.printerIds : []);
  }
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

  const handleAllowanceUpdate = useCallback(
    (nextAllowance: AllowanceSnapshot | null) => {
      const resolvedAllowance = nextAllowance ?? {
        ...liveAllowance,
        spentUsd: Math.max(liveAllowance.spentUsd, liveAllowance.allowanceUsd),
        exhausted: true,
      };
      setOverrideAllowance({ baseKey: allowanceBaseKey, allowance: resolvedAllowance });
      if (!liveAllowance.exhausted && resolvedAllowance.exhausted) {
        router.refresh();
      }
    },
    [allowanceBaseKey, liveAllowance, router],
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
    onAllowanceUpdate: handleAllowanceUpdate,
    onRestoreFocus: focusBodyAtEnd,
  });

  const { isEveryone, isPrinters, person, personUnavailable, selectedPrinters: selected, label, audience } =
    resolveGroupRecipientSelection({
      groupName,
      printers,
      people,
      recipients,
      chosenPrinterIds,
      fixedRecipient,
    });
  const copy = "Print " + selected.length + (selected.length === 1 ? " receipt" : " receipts");

  const audienceContext = fixedRecipient
    ? ""
    : personUnavailable
      ? "Recipient is no longer in this group"
      : isEveryone
        ? `To everyone in ${groupName}`
        : `To ${label || "no printers"}`;

  const captureQuery = person
    ? `?to=${encodeURIComponent(person.userId)}`
    : isPrinters && selected.length > 0
      ? `?${selected.map((printer) => `toPrinter=${encodeURIComponent(printer.id)}`).join("&")}`
      : "";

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

  const dock = (
    <div className="composer-dock">
      <div>
        {audienceContext && <p className="compose-context">{audienceContext}</p>}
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
            if (!fixedRecipient && !selected.length) setSettingsOpen(true);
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
                captureQuery={captureQuery}
                captureDisabled={selected.length === 0}
                onAttachPhoto={() => photoInput.current?.click()}
                onDictateCaption={showDictateCaption ? voiceInput.startRecording : undefined}
                photoUploading={uploading}
                pending={voiceInput.starting && Boolean(photoMediaId)}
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
                onChange={(event) => {
                  if (notice) setNotice("");
                  setBody(event.target.value);
                }}
                placeholder={fixedRecipient ? "Write to " + fixedRecipient.name + "…" : "Write a receipt…"}
              />
              {!fixedRecipient && (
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
              )}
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
      {!fixedRecipient && (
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
            <GroupRecipientFields
              groupName={groupName}
              printers={printers}
              people={people}
              recipients={recipients}
              chosenPrinterIds={chosenPrinterIds}
              personUnavailable={personUnavailable}
              onRecipientsChange={setRecipients}
              onChosenPrinterIdsChange={setChosenPrinterIds}
            />
          </div>
          <DialogClose render={<Button disabled={!selected.length} />}>Done</DialogClose>
        </DialogContent>
      )}
    </div>
  );

  if (fixedRecipient) return dock;
  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
      {dock}
    </Dialog>
  );
}
