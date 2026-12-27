"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Camera as CameraIcon, ImagePlus, SlidersHorizontal, SwitchCamera } from "lucide-react";
import { Choice, StatusLine } from "./common";
import {
  GroupRecipientFields,
  resolveGroupRecipientSelection,
  type GroupRecipientPerson,
  type GroupRecipientPrinter,
} from "./group-recipient-fields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { sendMessageAction } from "@/lib/household/message-actions";
import type { MessageAudience } from "@receipty/shared/message-audience";
import { printPhotoAction } from "@/lib/media/media-actions";
import type { PhotoChoice } from "@/lib/media/media";
import { portraitPhoto, uploadClip, uploadOriginal, uploadPhoto } from "./photo-file";
import { useOperation } from "./use-operation";

export type CameraGroupOption = {
  id: string;
  name: string;
  printers: GroupRecipientPrinter[];
  /** The other people in the group. */
  people: GroupRecipientPerson[];
};

/** Where a photo from the camera goes: a fixed group (or printers/person in it), or a standalone destination picker. */
export type CameraDestination =
  | {
      kind: "group";
      groupId: string;
      groupName: string;
      printers: GroupRecipientPrinter[];
      /** The other people in the group. */
      people: GroupRecipientPerson[];
      /** Someone to send to from the start, when the camera opened from their page. */
      initialPersonId: string | null;
      /** Printers to send to from the start, when the camera opened from a printer-targeted composer. */
      initialPrinterIds: string[];
    }
  | {
      kind: "standalone";
      printers: { id: string; name: string }[];
      groups: CameraGroupOption[];
    };

/** How long the silent clip around a photo runs. */
const clipMilliseconds = 800;

/** Records a short silent clip from the live camera. Null when this browser cannot record. */
function recordClip(stream: MediaStream): Promise<Blob | null> {
  if (typeof MediaRecorder === "undefined") return Promise.resolve(null);
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { videoBitsPerSecond: 1_500_000 });
  } catch (error) {
    // A browser that cannot record this stream still takes the still.
    if (error instanceof DOMException) return Promise.resolve(null);
    throw error;
  }
  return new Promise((resolve) => {
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    // A failed recording leaves the still, which is the photo people asked for.
    recorder.onerror = () => resolve(null);
    recorder.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: recorder.mimeType }) : null);
    recorder.start();
    window.setTimeout(() => recorder.state === "recording" && recorder.stop(), clipMilliseconds);
  });
}

type Shot = { photo: Blob; clip: Blob | null; previewUrl: string };
type Facing = "user" | "environment";

/**
 * A full-height camera. The viewfinder shows the 3:4 crop that is saved, printed and shown, mirrored
 * only on screen for the front camera. The shutter sits at the bottom, between choosing/switching camera
 * and the print options. After a shot, the person prints it, takes it again, or keeps it without printing.
 * A kept photo stays private to them for 30 days, and its slip links to the full-size original.
 */
export function CameraCapture({
  destination,
  returnPath = null,
  ownPhotos,
}: {
  destination: CameraDestination;
  /** Where to return after printing. Null stays in Camera with a confirmation. */
  returnPath?: string | null;
  ownPhotos: ReactNode;
}) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState<"off" | "starting" | "live" | "unavailable">("off");
  const [facing, setFacing] = useState<Facing>("user");
  const [cameraCount, setCameraCount] = useState(0);
  const [shot, setShot] = useState<Shot>();
  const [stage, setStage] = useState<"capture" | "review">("capture");
  const [status, setStatus] = useState("");
  const capture = useOperation();
  const keep = useOperation();
  const printOperation = useOperation();
  const [selectedDestination, setSelectedDestination] = useState(() =>
    destination.kind === "standalone"
      ? destination.printers[0]
        ? `printer:${destination.printers[0].id}`
        : destination.groups[0]
          ? `group:${destination.groups[0].id}`
          : ""
      : "",
  );
  const [recipients, setRecipients] = useState(() =>
    destination.kind === "group"
      ? (destination.initialPersonId ?? (destination.initialPrinterIds.length ? "printers" : "everyone"))
      : "everyone",
  );
  const [chosenPrinterIds, setChosenPrinterIds] = useState<string[]>(() =>
    destination.kind === "group" ? destination.initialPrinterIds : [],
  );
  // The stored photo, once it has been stored, so printing after keeping stores it once.
  const saved = useRef<Promise<PhotoChoice> | null>(null);

  function stopCamera() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }
  useEffect(() => stopCamera, []);
  useEffect(() => {
    if (!shot) return;
    return () => URL.revokeObjectURL(shot.previewUrl);
  }, [shot]);
  useEffect(() => {
    if (camera === "live" && stage === "capture" && video.current) video.current.srcObject = stream.current;
  }, [camera, stage, facing]);

  async function startCamera(facingMode: Facing) {
    stopCamera();
    setCamera("starting");
    setStatus("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("No camera API", "NotSupportedError");
      // The camera's largest picture, for the full-size original. The viewfinder crops it to 3:4.
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 4096 }, height: { ideal: 4096 } },
        audio: false,
      });
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameraCount(devices.filter((device) => device.kind === "videoinput").length);
      setFacing(facingMode);
      setCamera("live");
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      stopCamera();
      setCamera("unavailable");
      setStatus(
        error.name === "NotAllowedError"
          ? "Camera permission was declined. Choose a photo instead."
          : "This device has no camera the page can use. Choose a photo instead.",
      );
    }
  }

  async function takePhoto() {
    const live = video.current;
    if (!live?.videoWidth || !stream.current) throw new Error("The camera is still starting. Wait for the picture, then try again.");
    const photo = await portraitPhoto(live, live.videoWidth, live.videoHeight);
    const clip = await recordClip(stream.current);
    setShot({ photo, clip, previewUrl: URL.createObjectURL(photo) });
    setStage("review");
  }

  async function takePickedPhoto(picked: File) {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(picked);
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      throw new Error("This browser cannot open that photo. Try another.");
    }
    const photo = await portraitPhoto(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    setShot({ photo, clip: null, previewUrl: URL.createObjectURL(photo) });
    setStage("review");
  }

  function retake() {
    setShot(undefined);
    saved.current = null;
    setStage("capture");
  }

  /** Stores the photo, its full-size original and its clip once, however many times it is asked. A failure can be tried again. */
  function save(): Promise<PhotoChoice> {
    if (!shot) throw new Error("There is no photo to keep.");
    saved.current ??= (async () => {
      const mediaId = await uploadPhoto(shot.photo, "photo");
      await uploadOriginal(shot.photo, mediaId);
      // A clip that cannot be kept leaves the photo, which still prints.
      const clipMediaId = shot.clip && (await uploadClip(shot.clip, mediaId));
      return { mediaId, clipMediaId };
    })().catch((error: unknown) => {
      saved.current = null;
      throw error;
    });
    return saved.current;
  }

  function keepWithoutPrinting() {
    setStatus("");
    keep.run(async () => {
      await save();
      retake();
      setStatus("Kept. Your photos stay for 30 days.");
      router.refresh();
    });
  }

  const activeGroup: CameraGroupOption | null =
    destination.kind === "group"
      ? {
          id: destination.groupId,
          name: destination.groupName,
          printers: destination.printers,
          people: destination.people,
        }
      : selectedDestination.startsWith("group:")
        ? (destination.groups.find((group) => group.id === selectedDestination.slice("group:".length)) ?? null)
        : null;
  const activePrinter =
    destination.kind === "standalone" && selectedDestination.startsWith("printer:")
      ? (destination.printers.find((printer) => printer.id === selectedDestination.slice("printer:".length)) ?? null)
      : null;

  const groupSelection = activeGroup
    ? resolveGroupRecipientSelection({
        groupName: activeGroup.name,
        printers: activeGroup.printers,
        people: activeGroup.people,
        recipients,
        chosenPrinterIds,
      })
    : null;
  const audience: MessageAudience = groupSelection?.audience ?? { kind: "everyone" };
  const slipCount = activePrinter ? 1 : (groupSelection?.selectedPrinters.length ?? 0);
  const printLabel = `Print ${slipCount} ${slipCount === 1 ? "receipt" : "receipts"}`;
  const destinationName = activePrinter
    ? activePrinter.name
    : groupSelection
      ? groupSelection.label || "no printers"
      : "";

  /** A print that fails stays in the countdown with its reason, for the person to try again or stop. */
  async function print() {
    const photo = await save();
    const result = activePrinter
      ? await printPhotoAction(activePrinter.id, photo, crypto.randomUUID())
      : activeGroup
        ? await sendMessageAction(activeGroup.id, crypto.randomUUID(), "", audience, photo)
        : { outcome: "refused" as const, reason: "Choose a printer or group first." };
    if (result.outcome === "refused") throw new Error(result.reason);
    if (returnPath) {
      stopCamera();
      router.push(returnPath);
      return;
    }
    retake();
    setStatus(`Photo sent to ${destinationName}.`);
    router.refresh();
  }

  const hasPrintOptions =
    destination.kind === "group"
      ? destination.people.length > 0 || destination.printers.length > 1
      : destination.printers.length > 1 || destination.groups.length > 0;

  const printOptions = hasPrintOptions && (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="icon-lg" aria-label={`Print options: ${destinationName}`} />}>
        <SlidersHorizontal aria-hidden="true" />
      </DialogTrigger>
      <DialogContent className="print-options-dialog" showCloseButton={false}>
        <DialogTitle>Print options</DialogTitle>
        <div className="print-settings-fields">
          {destination.kind === "standalone" && (destination.printers.length > 1 || destination.groups.length > 0) && (
            <Choice
              label="Destination"
              value={selectedDestination}
              onChange={(nextDestination) => {
                setSelectedDestination(nextDestination);
                setRecipients("everyone");
                setChosenPrinterIds([]);
              }}
            >
              {destination.printers.length > 0 && (
                <optgroup label="Your printers">
                  {destination.printers.map((printer) => (
                    <option key={printer.id} value={`printer:${printer.id}`}>
                      {printer.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {destination.groups.length > 0 && (
                <optgroup label="Groups">
                  {destination.groups.map((group) => (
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
        </div>
        <DialogClose render={<Button disabled={Boolean(activeGroup) && !slipCount} />}>Done</DialogClose>
      </DialogContent>
    </Dialog>
  );
  const otherFacing: Facing = facing === "user" ? "environment" : "user";
  return (
    <div className="camera">
      <div className="camera-frame" data-mirrored={stage === "capture" && camera === "live" && facing === "user"}>
        {stage !== "capture" && shot ? (
          <img src={shot.previewUrl} width={576} height={768} alt="The photo you took" />
        ) : camera === "live" ? (
          <video key={facing} ref={video} autoPlay muted playsInline aria-label="Live camera preview" />
        ) : (
          <div>
            <CameraIcon size={36} aria-hidden="true" />
          </div>
        )}
      </div>
      {stage === "capture" ? (
        <div className="camera-bar">
          <div className="camera-bar-left">
            {camera !== "unavailable" && (
              <Button
                variant="outline"
                size="icon-lg"
                aria-label="Choose a photo"
                title="Choose a photo"
                disabled={capture.pending}
                onClick={() => fileInput.current?.click()}
              >
                <ImagePlus aria-hidden="true" />
              </Button>
            )}
            {camera === "live" && cameraCount > 1 && (
              <Button
                variant="outline"
                size="icon-lg"
                aria-label={otherFacing === "user" ? "Use the front camera" : "Use the back camera"}
                onClick={() => startCamera(otherFacing)}
              >
                <SwitchCamera aria-hidden="true" />
              </Button>
            )}
          </div>
          {camera === "live" ? (
            <button
              type="button"
              className="shutter"
              aria-label="Take photo"
              aria-busy={capture.pending}
              disabled={capture.pending}
              onClick={() => capture.run(takePhoto)}
            />
          ) : camera === "unavailable" ? (
            <Button size="lg" onClick={() => fileInput.current?.click()}>
              Choose a photo
            </Button>
          ) : (
            <Button size="lg" onClick={() => startCamera(facing)} pending={camera === "starting"}>
              Enable camera
            </Button>
          )}
          <div>{printOptions}</div>
        </div>
      ) : (
        <div className="actions camera-actions">
          <Button
            pending={printOperation.pending}
            disabled={keep.pending || !slipCount}
            onClick={() => {
              setStatus("");
              printOperation.run(print);
            }}
          >
            {printLabel}
          </Button>
          <Button variant="outline" disabled={keep.pending || printOperation.pending} onClick={retake}>
            Retake
          </Button>
          <Button variant="ghost" pending={keep.pending} disabled={printOperation.pending} onClick={keepWithoutPrinting}>
            Keep without printing
          </Button>
          {printOptions}
        </div>
      )}
      <p className="text-meta camera-destination">
        {activePrinter
          ? `Prints on ${activePrinter.name}`
          : activeGroup
            ? `To ${destinationName}`
            : "Join a printer to print photos."}
      </p>
      <input
        ref={fileInput}
        className="sr-only"
        tabIndex={-1}
        type="file"
        accept="image/*"
        aria-label="Photo to use"
        onChange={(event) => {
          const picked = event.target.files?.[0];
          event.target.value = "";
          if (picked) capture.run(() => takePickedPhoto(picked));
        }}
      />
      {capture.feedback}
      {keep.feedback}
      {printOperation.feedback}
      <StatusLine message={status} />
      {stage === "capture" && ownPhotos}
    </div>
  );
}
