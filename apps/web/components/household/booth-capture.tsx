"use client";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { SlidersHorizontal } from "lucide-react";
import { Choice, StatusLine } from "./common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { BoothFrame } from "@/lib/booth/film";
import { printBoothStripAction } from "@/lib/booth/booth-actions";
import type { BoothDestination } from "@/lib/booth/keepsakes";
import { BoothViewfinder, CaptionMood, type BoothPreferences, type CaptionTone } from "./booth-viewfinder";
import boothStyle from "./booth.module.css";
import { uploadClip, uploadPhoto } from "./photo-file";
import { SlipCountdown } from "./slip-countdown";

/** Where a booth strip goes: a group or someone in it, or the person's own printer. */
export type BoothPlace =
  | {
      kind: "group";
      groupId: string;
      groupName: string;
      printers: { id: string; name: string; memberUserIds: string[] }[];
      /** The other people in the group. */
      people: { userId: string; name: string }[];
      initialPersonId: string | null;
    }
  | { kind: "printer"; printerId: string; printerName: string };

/**
 * The Photo Booth: three poses, then a strip at each printer after a countdown. Choosing a party
 * printer prints a strip there for each person in the photos.
 */
export function BoothCapture({
  place,
  captionsAvailable,
  returnPath,
}: {
  place: BoothPlace;
  /** False once the printer's AI allowance for the month is used up. Strips then print without captions. */
  captionsAvailable: boolean;
  returnPath: string;
}) {
  const router = useRouter();
  const [tone, setTone] = useState<CaptionTone>("Roast");
  const [personId, setPersonId] = useState(place.kind === "group" ? (place.initialPersonId ?? "") : "");
  const [partyPrinterId, setPartyPrinterId] = useState("");
  const [frames, setFrames] = useState<BoothFrame[] | null>(null);
  // Stop leaves the photos on the contact sheet, to print or retake: docs/design.md, "Print countdown".
  const [stopped, setStopped] = useState(false);
  const [notice, setNotice] = useState("");
  const printAgainButton = useRef<HTMLButtonElement>(null);
  const [preferences, setPreferences] = useState<BoothPreferences>();
  // One keepsake per capture, so printing it again after a lost answer prints nothing more.
  const keepsakeId = useRef("");

  const person = place.kind === "group" ? place.people.find((candidate) => candidate.userId === personId) : undefined;
  const printers =
    place.kind === "group"
      ? place.printers.filter((printer) => !person || printer.memberUserIds.includes(person.userId))
      : [{ id: place.printerId, name: place.printerName }];
  const partyPrinter = printers.find((printer) => printer.id === partyPrinterId);
  const otherStrips = printers.length - (partyPrinter ? 1 : 0);
  const summary = [
    otherStrips ? `${otherStrips} ${otherStrips === 1 ? "strip" : "strips"}` : "",
    partyPrinter ? `one strip for each person at ${partyPrinter.name}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const destination: BoothDestination =
    place.kind === "printer"
      ? { kind: "printer", printerId: place.printerId }
      : { kind: "group", groupId: place.groupId, audience: person ? { kind: "person", userId: person.userId } : { kind: "everyone" } };

  /** A print that fails stays in the countdown with its reason, for the person to try again or stop. */
  async function print(captured: BoothFrame[]) {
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
    router.push(returnPath);
  }

  const settings = (
    <Dialog>
      <DialogTrigger render={<Button variant="ghost" size="icon" title="Print settings" aria-label="Print settings" />}>
        <SlidersHorizontal aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="print-options-dialog" showCloseButton={false}>
        <DialogTitle>Print settings</DialogTitle>
        <div className="print-settings-fields">
          {place.kind === "group" && place.people.length > 0 && (
            <Choice label="Recipients" value={personId} onChange={setPersonId}>
              <option value="">Everyone in {place.groupName}</option>
              {place.people.map((candidate) => (
                <option key={candidate.userId} value={candidate.userId}>
                  {candidate.name}
                </option>
              ))}
            </Choice>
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
        <DialogClose render={<Button />}>Done</DialogClose>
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
      <div>
        {frames.map((frame) => (
          <img key={frame.description} alt={frame.description} src={frame.src} width={240} height={240} />
        ))}
      </div>
      <div className={boothStyle.flowers} aria-hidden="true">
        ✿ ✿
      </div>
    </div>
  );
  // The finish class carries the booth's paper colours, which the contact sheet uses.
  return (
    <div className={boothStyle.finish}>
      {stopped ? (
        <>
          {contactSheet}
          <div className="actions">
            <Button ref={printAgainButton} onClick={() => setStopped(false)}>
              {printers.length === 1 ? "Print strip" : "Print strips"}
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setStopped(false);
                setFrames(null);
                setNotice("");
              }}
            >
              Retake
            </Button>
          </div>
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
