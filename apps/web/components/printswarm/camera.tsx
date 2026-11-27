"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera as CameraIcon, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogTitle,
  DialogContent,
  DialogClose,
} from "@/components/ui/dialog";
import {
  BoothViewfinder,
  CaptionMood,
  type BoothPreferences,
  type CaptionTone,
} from "./booth-viewfinder";
import boothStyle from "./booth.module.css";
import { Choice, Unavailable } from "./common";
import { Disclosure } from "./disclosure";
import { PageHeader, Workspace } from "./shell-parts";
import { PrintCountdown } from "./countdown";
import { reviewHref, updateReview } from "./review";
import { PrinterTile, PrinterName } from "./identity";
import { Slip } from "./slip";
import { useDestination, submitSlip, type Destination } from "./destination";
import { people, type PersonId } from "@/lib/prototype/fixtures";
import type { PaperElement, PrintDocument } from "@/lib/prototype/print-document";

type Frame = { src?: string; description: string; clip?: string };
export function CameraSession(props: Destination & { kind: "camera" | "booth" }) {
  const { allowed, viewer, scenario, owned, query } = useDestination(props);
  if (!allowed) return <Unavailable home={owned[0] && "/printers/" + owned[0].id + "/console"} />;
  return (
    <Capture
      key={[
        viewer,
        scenario,
        props.groupId,
        props.printerId,
        props.kind,
        query.get("fromPerson"),
        query.get("to"),
        query.get("printers"),
      ].join("/")}
      {...props}
    />
  );
}
function Capture(props: Destination & { kind: "camera" | "booth" }) {
  const { viewer, name, scenario, owned, targets, group, query, base, printer, data } =
    useDestination(props);
  const router = useRouter();
  const booth = props.kind === "booth";
  const sender = printer ?? owned.find((p) => group?.printerIds.includes(p.id))!;
  const fromPerson = query.get("fromPerson");
  const dm =
    group && fromPerson && Object.hasOwn(people, fromPerson) ? (fromPerson as PersonId) : null;
  const [person, setPerson] = useState(dm ?? (query.get("to") as PersonId | null));
  const [ids, setIds] = useState<string[] | null>(query.get("printers")?.split(",") ?? null);
  const settingsPanel = useRef<HTMLDivElement>(null);
  const recipients = targets.filter((p) =>
    person ? p.members.includes(person) : ids === null || ids.includes(p.id),
  );
  const [party, setParty] = useState("");
  const boothPreferences = useRef<BoothPreferences>(undefined);
  const [tone, setTone] = useState<CaptionTone>("Roast");
  const [camera, setCamera] = useState<"idle" | "starting" | "ready" | "unavailable">("idle");
  const [frames, setFrames] = useState<Frame[]>([]);
  const [stage, setStage] = useState<"capture" | "shooting" | "review" | "countdown">("capture");
  const [error, setError] = useState("");
  const [frameReady, setFrameReady] = useState(false);
  const [captureId, setCaptureId] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(false);
  const unkeptClips = useRef(new Set<string>());
  function stopCamera() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      stopCamera();
      for (const url of unkeptClips.current) URL.revokeObjectURL(url);
      unkeptClips.current.clear();
    };
  }, []);
  async function startCamera() {
    setCamera("starting");
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error("Camera access needs a secure browser connection.");
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      if (!mounted.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      setCamera("ready");
    } catch (reason) {
      if (mounted.current) {
        stopCamera();
        setCamera("unavailable");
        setError(
          reason instanceof DOMException && reason.name === "NotAllowedError"
            ? "Camera permission was declined. Use the sample frames to continue."
            : "The camera is unavailable. Use the sample frames to continue.",
        );
      }
    }
  }
  useEffect(() => {
    if (stage === "capture" && camera === "ready" && video.current)
      video.current.srcObject = stream.current;
  }, [stage, camera]);
  async function takeFrame(): Promise<Frame> {
    const description = "Camera photo";
    const live = video.current;
    if (camera === "unavailable") return { description };
    if (!live?.videoWidth)
      throw new Error(
        "The camera is still starting. Wait for the preview and take the photo again.",
      );
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(live.videoWidth, 960);
    canvas.height = Math.round((live.videoHeight * canvas.width) / live.videoWidth);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not capture the photo.");
    context.drawImage(live, 0, 0, canvas.width, canvas.height);
    const frame: Frame = {
      src: canvas.toDataURL("image/jpeg", 0.84),
      description,
    };
    if (!stream.current || typeof MediaRecorder === "undefined") return frame;
    try {
      const motion = new MediaRecorder(stream.current);
      recorder.current = motion;
      const chunks: BlobPart[] = [];
      const clip = await new Promise<Blob>((resolve, reject) => {
        motion.ondataavailable = (event) => {
          if (event.data.size) chunks.push(event.data);
        };
        motion.onerror = () => reject(new Error("Motion unavailable"));
        motion.onstop = () => resolve(new Blob(chunks, { type: motion.mimeType }));
        motion.start();
        window.setTimeout(() => {
          if (motion.state === "recording") motion.stop();
        }, 550);
      });
      if (clip.size && mounted.current) {
        frame.clip = URL.createObjectURL(clip);
        unkeptClips.current.add(frame.clip);
      }
    } catch {
      setError("Motion was unavailable. Your still photo is ready.");
    }
    return frame;
  }
  async function shoot() {
    setFrames([]);
    setStage("shooting");
    try {
      const frame = await takeFrame();
      if (!mounted.current) return;
      setFrames([frame]);
      setCaptureId(crypto.randomUUID());
      setStage("review");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Capture failed. Try again.");
      setStage("capture");
    }
  }
  const partyPrinter = booth && recipients.find((p) => p.id === party);
  const copies = Object.fromEntries(
    recipients.map((p) => [p.id, partyPrinter && p.id === party ? 3 : 1]),
  );
  const total = Object.values(copies).reduce((sum, n) => sum + n, 0);
  const slipCount = total + (total === 1 ? " slip" : " slips");
  const summary = partyPrinter
    ? (recipients.length > 1 ? slipCount + " · " : "") + "3 strips at " + partyPrinter.name
    : slipCount;
  const captions =
    tone === "Roast"
      ? [
          "The committee comes to order.",
          "Someone has a very strong opinion.",
          "Three meetings. Zero decisions.",
        ]
      : [
          "The Sunday regulars.",
          "The best seats are next to each other.",
          "Always room for one more.",
        ];
  const elements: PaperElement[] = frames.flatMap((frame, index): PaperElement[] => {
    const photo: PaperElement = { type: "photo", src: frame.src, description: frame.description };
    return booth && scenario !== "budget"
      ? [photo, { type: "caption", text: captions[index] }]
      : [photo];
  });
  if (booth && captureId)
    elements.push({
      type: "qr",
      href: "/keepsake/" + captureId,
      label: "Keep the photos",
    });
  const doc: PrintDocument = {
    title: booth ? "Photo Booth" : "From " + name,
    audience: booth
      ? scenario === "budget"
        ? "Photo strip"
        : tone + " mode"
      : "To " + (person ? people[person] : (group?.name ?? sender.name)),
    theme: booth ? "strip" : "message",
    printerId: sender.id,
    elements,
  };
  const home = dm ? base + "/people/" + dm : base;
  const captureKey = (data.freshAccounts.includes(viewer) ? "new/" : "") + viewer + home;
  function keep(print: boolean) {
    stopCamera();
    unkeptClips.current.clear();
    updateReview((s) => ({
      ...s,
      captures: { ...s.captures, [captureKey]: doc, [captureId]: doc },
      media: {
        ...s.media,
        [captureId]: {
          owner: viewer,
          personId: person ?? undefined,
          groupId: group?.id,
          printerId: sender.id,
          clips: frames.map((f) => f.clip ?? null),
          notice: booth && error ? error : undefined,
        },
      },
    }));
    const partyDocuments = partyPrinter
      ? {
          [partyPrinter.id]: ["The Table Captain", "The Early Bird", "The Bread Scout"].map(
            (alias, index) => ({
              ...doc,
              title: scenario === "budget" ? "Photo Booth · Strip " + (index + 1) : "For " + alias,
            }),
          ),
        }
      : undefined;
    if (print)
      submitSlip({
        id: "send-" + captureId,
        document: doc,
        partyDocuments,
        destinations: recipients.map((p) => p.id),
        copies,
        viewer,
        scenario,
        groupId: group?.id,
        personId: person ?? undefined,
        action: booth ? "printed a booth strip" : "printed a photo",
        privateOwner: group ? undefined : viewer,
      });
    router.push(
      reviewHref(
        booth && !print && (!person || person === viewer) ? "/keepsake/" + captureId : home,
        query,
      ),
    );
  }
  const destinationLabel = person
    ? people[person]
    : group && recipients.length === targets.length
      ? group.name
      : recipients.map((printer) => printer.name).join(", ") || "Choose printers";
  const optionsFields = (
    <div className="stack">
      {group && !dm && (
        <div className="recipient-picker">
          <Choice
            label="Recipients"
            value={person ?? (ids === null ? "everyone" : "printers")}
            onChange={(choice) => {
              setPerson(
                choice === "everyone" || choice === "printers" ? null : (choice as PersonId),
              );
              setIds(choice === "printers" ? [] : null);
            }}
          >
            <option value="everyone">Everyone in {group.name}</option>
            <option value="printers">Choose printers…</option>
            <optgroup label="People">
              {Array.from(new Set(targets.flatMap((printer) => printer.members))).map((id) => (
                <option key={id} value={id}>
                  {data.profiles[id]?.name ?? people[id]}
                </option>
              ))}
            </optgroup>
          </Choice>
          {!person && ids && (
            <fieldset className="printer-checklist">
              <legend className="sr-only">Choose printers</legend>
              {targets.map((printer) => (
                <label key={printer.id}>
                  <PrinterTile printer={printer} size={20} />
                  <PrinterName printer={printer} />
                  <input
                    type="checkbox"
                    aria-label={printer.name}
                    checked={ids.includes(printer.id)}
                    onChange={(event) =>
                      setIds(
                        event.target.checked
                          ? [...ids, printer.id]
                          : ids.filter((id) => id !== printer.id),
                      )
                    }
                  />
                </label>
              ))}
            </fieldset>
          )}
        </div>
      )}
      {booth && (
        <>
          <Choice
            label="We’re at this printer"
            value={partyPrinter ? party : ""}
            onChange={setParty}
          >
            <option value="">No party printer</option>
            {recipients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Choice>
          {scenario !== "budget" && stage !== "capture" && (
            <CaptionMood tone={tone} onChange={setTone} />
          )}
        </>
      )}
      {!booth && camera === "idle" && (
        <Button variant="ghost" onClick={() => setCamera("unavailable")}>
          Use sample frames
        </Button>
      )}
    </div>
  );
  const options = booth ? (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" size="icon" title="Print settings" aria-label="Print settings" />
        }
      >
        <SlidersHorizontal aria-hidden="true" />
      </DialogTrigger>
      <DialogContent
        className="print-options-dialog"
        showCloseButton={false}
        ref={settingsPanel}
        initialFocus={(interaction) => (interaction === "keyboard" ? true : settingsPanel.current)}
        onPointerDownCapture={(event) => {
          event.currentTarget.dataset.pointerFocus = "";
        }}
        onKeyDownCapture={(event) => {
          delete event.currentTarget.dataset.pointerFocus;
        }}
      >
        <DialogTitle>Print settings</DialogTitle>
        <div className="print-settings-fields">
          {optionsFields}
          <p className="text-meta">{group && !dm ? summary : destinationLabel + " · " + summary}</p>
        </div>
        <DialogClose render={<Button disabled={!total} />}>Done</DialogClose>
      </DialogContent>
    </Dialog>
  ) : (
    (group || camera === "idle") && (
      <Disclosure
        title={
          <>
            <span>Print options</span>
            <small>{destinationLabel}</small>
          </>
        }
      >
        {optionsFields}
      </Disclosure>
    )
  );
  const photos =
    booth && frames.length ? (
      <div className={boothStyle.contact} role="group" aria-label="Your three photos">
        <div>
          {frames.map((frame) => (
            <img
              key={frame.description}
              alt={frame.description}
              src={frame.src}
              width={240}
              height={240}
            />
          ))}
        </div>
        <div className={boothStyle.flowers} aria-hidden="true">
          ✿ ✿
        </div>
      </div>
    ) : undefined;
  return (
    <Workspace>
      <PageHeader
        title={booth ? "Photo Booth" : "Camera"}
        back={{ href: home, parent: dm ? people[dm] : (group?.name ?? sender.name) }}
      />
      <div className={"content" + (booth && stage !== "capture" ? " " + boothStyle.finish : "")}>
        {stage === "countdown" ? (
          <PrintCountdown
            document={doc}
            preview={photos}
            destinations={recipients}
            summary={summary}
            onPrint={() => keep(true)}
            onStop={() => setStage("review")}
          >
            {options}
          </PrintCountdown>
        ) : stage === "review" ? (
          <div className="stack">
            {photos ?? <Slip document={doc} />}
            <div className="actions">
              <Button onClick={() => setStage("countdown")} disabled={!total}>
                Print {summary}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  frames.forEach((f) => {
                    if (f.clip) {
                      URL.revokeObjectURL(f.clip);
                      unkeptClips.current.delete(f.clip);
                    }
                  });
                  setFrames([]);
                  setFrameReady(false);
                  setStage("capture");
                }}
              >
                Retake
              </Button>
              <Button variant="ghost" onClick={() => keep(false)}>
                Keep without printing
              </Button>
            </div>
            {options}
          </div>
        ) : booth ? (
          <BoothViewfinder
            initial={boothPreferences.current}
            mood={<CaptionMood tone={tone} onChange={setTone} />}
            budgetUsed={scenario === "budget"}
            settings={options}
            hasPrinters={total > 0}
            onCapture={(captured, notice, preferences) => {
              boothPreferences.current = preferences;
              const photos = captured.map(({ src, description, motion }) => {
                const clip = motion && URL.createObjectURL(motion);
                if (clip) unkeptClips.current.add(clip);
                return { src, description, clip };
              });
              setFrames(photos);
              setError(notice);
              setCaptureId(crypto.randomUUID());
              setStage("countdown");
            }}
          />
        ) : (
          <>
            <div className="viewfinder">
              <video
                ref={video}
                autoPlay
                muted
                onLoadedData={() => setFrameReady(true)}
                playsInline
                hidden={camera !== "ready"}
                aria-label="Live camera preview"
              />
              {camera !== "ready" && (
                <div>
                  <CameraIcon size={36} />
                  <span>
                    {camera === "unavailable"
                      ? "Sample frames"
                      : camera === "starting"
                        ? "Opening camera…"
                        : ""}
                  </span>
                </div>
              )}
            </div>
            <div className="camera-controls">
              {error && (
                <p role="status" className="text-meta">
                  {error}
                </p>
              )}
              <div className="actions">
                {camera === "idle" || camera === "starting" ? (
                  <>
                    <Button onClick={startCamera} disabled={camera === "starting"}>
                      Enable camera
                    </Button>
                  </>
                ) : (
                  <Button
                    disabled={!total || stage === "shooting" || (camera === "ready" && !frameReady)}
                    onClick={shoot}
                  >
                    {stage === "shooting" ? "Capturing…" : "Take photo"}
                  </Button>
                )}
              </div>
              {options}
              {data.captures[captureKey] && (
                <Disclosure title="Last kept capture">
                  <Slip document={data.captures[captureKey]} />
                </Disclosure>
              )}
            </div>
          </>
        )}
      </div>
    </Workspace>
  );
}
