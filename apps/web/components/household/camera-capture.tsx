"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useRouter } from "next/navigation";
import { Camera as CameraIcon } from "lucide-react";
import { Choice, StatusLine } from "./common";
import { Disclosure } from "./disclosure";
import { Button } from "@/components/ui/button";
import { sendMessageAction } from "@/lib/household/message-actions";
import type { MessageAudience } from "@/lib/household/message-audience";
import { printPhotoAction } from "@/lib/media/media-actions";
import type { PhotoChoice } from "@/lib/media/media";
import { uploadClip, uploadPhoto } from "./photo-file";
import { SlipCountdown } from "./slip-countdown";
import { useOperation } from "./use-operation";

/** Where a photo from the camera goes: a group, someone in it, or the person's own printer. */
export type CameraDestination =
  | {
      kind: "group";
      groupId: string;
      groupName: string;
      printers: { id: string; memberUserIds: string[] }[];
      /** The other people in the group. */
      people: { userId: string; name: string }[];
      /** Someone to send to from the start, when the camera opened from their page. */
      initialPersonId: string | null;
    }
  | { kind: "printer"; printerId: string; printerName: string };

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

/**
 * Takes one photo with a short silent clip, then lets the person print it, take it again, or keep
 * it without printing. A kept photo stays private to them for 30 days. While capturing, the
 * viewfinder and its controls sit side by side on wide screens. `ownPhotos` goes with the controls.
 */
export function CameraCapture({
  destination,
  returnPath,
  ownPhotos,
}: {
  destination: CameraDestination;
  returnPath: string;
  ownPhotos: ReactNode;
}) {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  const [camera, setCamera] = useState<"off" | "starting" | "live" | "unavailable">("off");
  const [shot, setShot] = useState<Shot>();
  const [stage, setStage] = useState<"capture" | "review" | "countdown">("capture");
  const [status, setStatus] = useState("");
  // Taking a photo records a short clip first, so the button shows that it is working.
  const capture = useOperation();
  const keep = useOperation();
  const [personId, setPersonId] = useState(destination.kind === "group" ? (destination.initialPersonId ?? "") : "");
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
  }, [camera, stage]);

  async function startCamera() {
    setCamera("starting");
    setStatus("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("No camera API", "NotSupportedError");
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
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
    const canvas = document.createElement("canvas");
    canvas.width = live.videoWidth;
    canvas.height = live.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not take the photo. Choose a photo instead.");
    context.drawImage(live, 0, 0);
    const photo = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!photo) throw new Error("This browser could not take the photo. Try again.");
    const clip = await recordClip(stream.current);
    setShot({ photo, clip, previewUrl: URL.createObjectURL(photo) });
    setStage("review");
  }

  function retake() {
    setShot(undefined);
    saved.current = null;
    setStage("capture");
  }

  /** Stores the photo and its clip once, however many times it is asked. */
  function save(): Promise<PhotoChoice> {
    if (!shot) throw new Error("There is no photo to keep.");
    return (saved.current ??= (async () => {
      const mediaId = await uploadPhoto(shot.photo, "photo");
      // A clip that cannot be kept leaves the photo, which still prints.
      const clipMediaId = shot.clip && (await uploadClip(shot.clip, mediaId));
      return { mediaId, clipMediaId };
    })());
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

  /** A print that fails stays in the countdown with its reason, for the person to try again or stop. */
  async function print() {
    const photo = await save();
    const result =
      destination.kind === "printer"
        ? await printPhotoAction(destination.printerId, photo, crypto.randomUUID())
        : await sendMessageAction(destination.groupId, crypto.randomUUID(), "", audience, null, photo);
    if (result.outcome === "refused") throw new Error(result.reason);
    stopCamera();
    router.push(returnPath);
  }

  const person = destination.kind === "group" ? destination.people.find((candidate) => candidate.userId === personId) : undefined;
  const audience: MessageAudience = person ? { kind: "person", userId: person.userId } : { kind: "everyone" };
  const slipCount =
    destination.kind === "printer"
      ? 1
      : destination.printers.filter((printer) => !person || printer.memberUserIds.includes(person.userId)).length;
  const printLabel = `Print ${slipCount} ${slipCount === 1 ? "slip" : "slips"}`;
  const summary =
    printLabel + " · " + (destination.kind === "printer" ? destination.printerName : (person?.name ?? destination.groupName));

  // A group's recipients sit in "Print options", as the design has them. A printer's camera prints only there.
  const printOptions =
    destination.kind === "group" && destination.people.length > 0 && stage !== "countdown" ? (
      <Disclosure
        title={
          <>
            Print options <small>{person?.name ?? destination.groupName}</small>
          </>
        }
      >
        <Choice label="Recipients" value={personId} onChange={setPersonId}>
          <option value="">Everyone in {destination.groupName}</option>
          {destination.people.map((candidate) => (
            <option key={candidate.userId} value={candidate.userId}>
              {candidate.name}
            </option>
          ))}
        </Choice>
      </Disclosure>
    ) : null;
  if (stage === "capture")
    return (
      <>
        <div className="viewfinder">
          {camera === "live" ? (
            <video ref={video} autoPlay muted playsInline aria-label="Live camera preview" />
          ) : (
            <div>
              <CameraIcon size={36} aria-hidden="true" />
            </div>
          )}
        </div>
        <div className="camera-controls">
          <div className="actions">
            {camera === "live" ? (
              <Button pending={capture.pending} onClick={() => capture.run(takePhoto)}>
                Take photo
              </Button>
            ) : camera === "unavailable" ? (
              <Button onClick={() => fileInput.current?.click()}>Choose a photo</Button>
            ) : (
              <Button onClick={startCamera} pending={camera === "starting"}>
                Enable camera
              </Button>
            )}
          </div>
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
              if (!picked) return;
              setShot({ photo: picked, clip: null, previewUrl: URL.createObjectURL(picked) });
              setStage("review");
            }}
          />
          {printOptions}
          {capture.feedback}
          <StatusLine message={status} />
          {ownPhotos}
        </div>
      </>
    );
  return (
    <div className="stack">
      {printOptions}
      {shot && <img className="camera-review" src={shot.previewUrl} alt="The photo you took" />}
      {stage === "countdown" ? (
        <SlipCountdown
          summary={summary}
          onPrint={print}
          onStop={() => {
            // A stopped print still keeps the photo, privately. Its button shows that, and keeps the focus Stop had.
            flushSync(() => setStage("review"));
            keepButton.current?.focus();
            keep.run(async () => {
              await save();
              setStatus("Not printed. The photo is kept for 30 days.");
              router.refresh();
            });
          }}
        />
      ) : (
        <div className="actions">
          <Button
            disabled={keep.pending || !slipCount}
            onClick={() => {
              setStatus("");
              setStage("countdown");
            }}
          >
            {printLabel}
          </Button>
          <Button variant="outline" disabled={keep.pending} onClick={retake}>
            Retake
          </Button>
          <Button ref={keepButton} variant="ghost" pending={keep.pending} onClick={keepWithoutPrinting}>
            Keep without printing
          </Button>
        </div>
      )}
      {keep.feedback}
      <StatusLine message={status} />
    </div>
  );
}
