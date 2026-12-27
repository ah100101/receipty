"use client";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Choice, StatusLine } from "./common";
import {
  GroupRecipientFields,
  resolveGroupRecipientSelection,
  type GroupRecipientPerson,
  type GroupRecipientPrinter,
} from "./group-recipient-fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { BoothFrame } from "@/lib/booth/film";
import { printBoothStripAction } from "@/lib/booth/booth-actions";
import type { BoothDestination } from "@/lib/booth/keepsakes";
import { BoothViewfinder, CaptionMood, type BoothPreferences, type CaptionTone } from "./booth-viewfinder";
import boothStyle from "./booth.module.css";
import { uploadClip, uploadPhoto } from "./photo-file";
import { SlipCountdown } from "./slip-countdown";
import { useOperation } from "./use-operation";

export type BoothGroupOption = {
  id: string;
  name: string;
  captionsAvailable: boolean;
  printers: GroupRecipientPrinter[];
  /** The other people in the group. */
  people: GroupRecipientPerson[];
};

/** Where a booth strip goes: a fixed group (or printers/someone in it), or a standalone destination picker. */
export type BoothPlace =
  | {
      kind: "group";
      groupId: string;
      groupName: string;
      captionsAvailable: boolean;
      printers: GroupRecipientPrinter[];
      /** The other people in the group. */
      people: GroupRecipientPerson[];
      initialPersonId: string | null;
      initialPrinterIds: string[];
    }
  | {
      kind: "standalone";
      printers: { id: string; name: string; captionsAvailable: boolean }[];
      groups: BoothGroupOption[];
    };

/**
 * The Photo Booth: three poses, then a strip at each printer after a countdown. Choosing a party
 * printer prints a strip there for each person in the photos.
 */
export function BoothCapture({
  place,
  returnPath = null,
}: {
  place: BoothPlace;
  /** Where to return after printing. Null stays in Photo Booth with a confirmation. */
  returnPath?: string | null;
}) {
  const router = useRouter();
  const [tone, setTone] = useState<CaptionTone>("Compliment");
  const [selectedDestination, setSelectedDestination] = useState(() =>
    place.kind === "standalone"
      ? place.printers[0]
        ? `printer:${place.printers[0].id}`
        : place.groups[0]
          ? `group:${place.groups[0].id}`
          : ""
      : "",
  );
  const [recipients, setRecipients] = useState(() =>
    place.kind === "group"
      ? (place.initialPersonId ?? (place.initialPrinterIds.length ? "printers" : "everyone"))
      : "everyone",
  );
  const [chosenPrinterIds, setChosenPrinterIds] = useState<string[]>(() =>
    place.kind === "group" ? place.initialPrinterIds : [],
  );
  const [partyPrinterId, setPartyPrinterId] = useState("");
  const [frames, setFrames] = useState<BoothFrame[] | null>(null);
  // Stop leaves the photos on the contact sheet, to print or retake: docs/design.md, "Print countdown".
  const [stopped, setStopped] = useState(false);
  const [notice, setNotice] = useState("");
  const printAgainButton = useRef<HTMLButtonElement>(null);
  const reprint = useOperation();
  const [preferences, setPreferences] = useState<BoothPreferences>();
  // One keepsake per capture, so printing it again after a lost answer prints nothing more.
  const keepsakeId = useRef("");

  const activeGroup: BoothGroupOption | null =
    place.kind === "group"
      ? {
          id: place.groupId,
          name: place.groupName,
          captionsAvailable: place.captionsAvailable,
          printers: place.printers,
          people: place.people,
        }
      : selectedDestination.startsWith("group:")
        ? (place.groups.find((group) => group.id === selectedDestination.slice("group:".length)) ?? null)
        : null;
  const activePrinter =
    place.kind === "standalone" && selectedDestination.startsWith("printer:")
      ? (place.printers.find((printer) => printer.id === selectedDestination.slice("printer:".length)) ?? null)
      : null;

  const captionsAvailable = activePrinter ? activePrinter.captionsAvailable : (activeGroup?.captionsAvailable ?? false);
  const groupSelection = activeGroup
    ? resolveGroupRecipientSelection({
        groupName: activeGroup.name,
        printers: activeGroup.printers,
        people: activeGroup.people,
        recipients,
        chosenPrinterIds,
      })
    : null;
  const printers = activePrinter
    ? [{ id: activePrinter.id, name: activePrinter.name }]
    : (groupSelection?.selectedPrinters ?? []);
  const partyPrinter = printers.find((printer) => printer.id === partyPrinterId);
  const otherStrips = printers.length - (partyPrinter ? 1 : 0);
  const destinationLabel = activePrinter
    ? activePrinter.name
    : groupSelection
      ? groupSelection.label || "no printers"
      : "";
  const summary = [
    otherStrips ? `${otherStrips} ${otherStrips === 1 ? "strip" : "strips"}` : "",
    partyPrinter ? `one strip for each person at ${partyPrinter.name}` : "",
    !partyPrinter && destinationLabel ? destinationLabel : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const destination: BoothDestination | null = activePrinter
    ? { kind: "printer", printerId: activePrinter.id }
    : activeGroup && groupSelection && printers.length > 0
      ? { kind: "group", groupId: activeGroup.id, audience: groupSelection.audience }
      : null;

  /** A print that fails stays in the countdown with its reason, for the person to try again or stop. */
  async function print(captured: BoothFrame[]) {
    if (!destination) throw new Error("Choose a printer or group first.");
    const shots = await Promise.all(
      captured.map(async (frame) => {
        const mediaId = await uploadPhoto(await (await fetch(frame.src)).blob(), "photo");
        // A clip that cannot be kept leaves its photo, which still prints.
        const clipMediaId = frame.motion ? await uploadClip(frame.motion, mediaId) : null;
        return { mediaId, clipMediaId };
      }),
    );
    const result = await printBoothStripAction(
      keepsakeId.current,
      destination,
      partyPrinter?.id ?? null,
      captionsAvailable ? tone : null,
      shots,
    );
    if (result.outcome === "refused") throw new Error(result.reason);
    if (returnPath) {
      router.push(returnPath);
      return;
    }
    setStopped(false);
    setFrames(null);
    setNotice(`Strip sent to ${destinationLabel}.`);
  }

  const settings = (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="icon-lg" aria-label={`Print options: ${summary}`} />}>
        <SlidersHorizontal aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="print-options-dialog" showCloseButton={false}>
        <DialogTitle>Print options</DialogTitle>
        <div className="print-settings-fields">
          {place.kind === "standalone" && (place.printers.length > 1 || place.groups.length > 0) && (
            <Choice
              label="Destination"
              value={selectedDestination}
              onChange={(nextDestination) => {
                setSelectedDestination(nextDestination);
                setRecipients("everyone");
                setChosenPrinterIds([]);
                setPartyPrinterId("");
              }}
            >
              {place.printers.length > 0 && (
                <optgroup label="Your printers">
                  {place.printers.map((printer) => (
                    <option key={printer.id} value={`printer:${printer.id}`}>
                      {printer.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {place.groups.length > 0 && (
                <optgroup label="Groups">
                  {place.groups.map((group) => (
                    <option key={group.id} value={`group:${group.id}`}>
                      {group.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </Choice>
          )}
          {activeGroup && groupSelection && (activeGroup.people.length > 0 || activeGroup.printers.length > 1) && (
            <GroupRecipientFields
              groupName={activeGroup.name}
              printers={activeGroup.printers}
              people={activeGroup.people}
              recipients={recipients}
              chosenPrinterIds={chosenPrinterIds}
              personUnavailable={groupSelection.personUnavailable}
              onRecipientsChange={setRecipients}
              onChosenPrinterIdsChange={setChosenPrinterIds}
            />
          )}
          <Choice label="We’re at this printer" value={partyPrinter ? partyPrinterId : ""} onChange={setPartyPrinterId}>
            <option value="">No party printer</option>
            {printers.map((printer) => (
              <option key={printer.id} value={printer.id}>
                {printer.name}
              </option>
            ))}
          </Choice>
          <p className="text-meta">{summary}</p>
        </div>
        <DialogClose render={<Button disabled={Boolean(activeGroup) && !printers.length} />}>Done</DialogClose>
      </DialogContent>
    </Dialog>
  );

  if (!frames)
    return (
      <>
        <BoothViewfinder
          initial={preferences}
          mood={<CaptionMood tone={tone} onChange={setTone} />}
          budgetUsed={!captionsAvailable}
          settings={settings}
          hasPrinters={printers.length > 0}
          onCapture={(captured, captureNotice, chosen) => {
            setPreferences(chosen);
            keepsakeId.current = crypto.randomUUID();
            setNotice(captureNotice);
            setFrames(captured);
          }}
        />
        <StatusLine message={notice} />
      </>
    );
  const contactSheet = (
    <div className={boothStyle.contact} role="group" aria-label="Your three photos">
      {frames.map((frame) => (
        <img key={frame.description} alt={frame.description} src={frame.src} width={240} height={240} />
      ))}
    </div>
  );
  return (
    <div className={boothStyle.finish}>
      {stopped ? (
        <>
          {contactSheet}
          <div className="actions">
            <Button
              ref={printAgainButton}
              pending={reprint.pending}
              disabled={!printers.length}
              onClick={() => reprint.run(() => print(frames))}
            >
              {printers.length === 1 ? "Print strip" : "Print strips"}
            </Button>
            <Button
              variant="outline"
              disabled={reprint.pending}
              onClick={() => {
                setStopped(false);
                setFrames(null);
                setNotice("");
              }}
            >
              Retake
            </Button>
          </div>
          {reprint.feedback}
        </>
      ) : (
        <SlipCountdown
          preview={contactSheet}
          summary={summary}
          onPrint={() => print(frames)}
          onStop={() => {
            // Focus was in the countdown, so it moves to printing again.
            flushSync(() => setStopped(true));
            printAgainButton.current?.focus();
          }}
        />
      )}
      <StatusLine message={notice} />
    </div>
  );
}
