"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera as CameraIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
  const { allowed, viewer, scenario, owned } = useDestination(props);
  if (!allowed) return <Unavailable home={owned[0] && "/printers/" + owned[0].id + "/console"} />;
  return (
    <Capture
      key={[viewer, scenario, props.groupId, props.printerId, props.kind].join("/")}
      {...props}
    />
  );
}
function Capture(props: Destination & { kind: "camera" | "booth" }) {
  const { viewer, name, scenario, owned, targets, group, query, base, printer, data } =
    useDestination(props);
  const router = useRouter();
  const booth = props.kind === "booth",
    count = booth ? 3 : 1;
  const sender = printer ?? owned.find((p) => group?.printerIds.includes(p.id))!;
  const [person, setPerson] = useState(query.get("to") as PersonId | null);
  const initialIds = query.get("printers")?.split(",") ?? targets.map((p) => p.id);
  const [ids, setIds] = useState(initialIds);
  const recipients = targets.filter((p) =>
    person ? p.members.includes(person) : ids.includes(p.id),
  );
  const [party, setParty] = useState("");
  const [tone, setTone] = useState("Roast");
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
  async function takeFrame(index: number): Promise<Frame> {
    const description = booth ? "Booth frame " + (index + 1) : "Camera photo";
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
    const next: Frame[] = [];
    try {
      for (let i = 0; i < count; i++) {
        if (i) await new Promise((resolve) => window.setTimeout(resolve, 450));
        if (!mounted.current) return;
        const frame = await takeFrame(i);
        if (!mounted.current) return;
        next.push(frame);
        setFrames([...next]);
      }
      setCaptureId(crypto.randomUUID());
      setStage(booth ? "countdown" : "review");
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
  const summary =
    total +
    " " +
    (total === 1 ? "slip" : "slips") +
    (partyPrinter ? " · 3 strips at " + partyPrinter.name : "");
  const elements: PaperElement[] = (
    frames.length
      ? frames
      : Array.from({ length: count }, (_, i) => ({
          description: booth ? "Booth frame " + (i + 1) : "Camera photo",
          src: undefined,
        }))
  ).map((f) => ({ type: "photo", src: f.src, description: f.description }));
  if (booth && scenario !== "budget" && frames.length)
    elements.push({
      type: "caption",
      text:
        tone === "Roast"
          ? "The Table Committee. Three meetings, zero decisions."
          : "The Sunday Regulars. Always room for one more.",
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
  const captureKey = (data.freshAccounts.includes(viewer) ? "new/" : "") + viewer + base;
  const sourcePerson = query.get("fromPerson");
  const home =
    group && sourcePerson && Object.hasOwn(people, sourcePerson)
      ? base + "/people/" + sourcePerson
      : base;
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
          clips: frames.flatMap((f) => (f.clip ? [f.clip] : [])),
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
    router.push(reviewHref(home, query));
  }
  const options = (group || booth || camera === "idle") && (
    <Disclosure
      title={
        <>
          <span>Print options</span>
          <small>
            {person
              ? people[person]
              : group && recipients.length === targets.length
                ? group.name
                : recipients.map((printer) => printer.name).join(", ") || "Choose printers"}
          </small>
        </>
      }
    >
      <div className="stack">
        {group && (
          <fieldset className="capture-destinations">
            <legend>Printers</legend>
            <div>
              {targets.map((printer) => (
                <label key={printer.id}>
                  <Checkbox
                    checked={recipients.some((item) => item.id === printer.id)}
                    onCheckedChange={(checked) => {
                      const selected = recipients.map((item) => item.id);
                      setIds(
                        checked
                          ? [...selected, printer.id]
                          : selected.filter((id) => id !== printer.id),
                      );
                      setPerson(null);
                    }}
                  />
                  <PrinterTile printer={printer} size={20} />
                  <PrinterName printer={printer} />
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {group && (
          <Choice
            label="Address to"
            value={person ?? ""}
            onChange={(id) => setPerson((id as PersonId) || null)}
          >
            <option value="">Selected printers</option>
            {Array.from(new Set(targets.flatMap((p) => p.members))).map((id) => (
              <option key={id} value={id}>
                {people[id]}
              </option>
            ))}
          </Choice>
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
            {scenario !== "budget" && (
              <ToggleGroup
                aria-label="Caption mode"
                value={[tone]}
                onValueChange={(values) => {
                  if (values[0]) setTone(values[0]);
                }}
              >
                {["Roast", "Compliment"].map((t) => (
                  <ToggleGroupItem key={t} value={t}>
                    {t}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
          </>
        )}
        {camera === "idle" && (
          <Button variant="ghost" onClick={() => setCamera("unavailable")}>
            Use sample frames
          </Button>
        )}
      </div>
    </Disclosure>
  );
  return (
    <Workspace>
      <PageHeader
        title={booth ? "Photo Booth" : "Camera"}
        back={{ href: home, label: "Back to " + (group?.name ?? sender.name) }}
      />
      <div className="content">
        {stage === "countdown" ? (
          <PrintCountdown
            document={doc}
            destinations={recipients}
            summary={summary}
            onPrint={() => keep(true)}
            onStop={() => setStage("review")}
          >
            {options}
          </PrintCountdown>
        ) : stage === "review" ? (
          <div className="stack">
            <Slip document={doc} />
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
            {error && (
              <p role="status" className="text-meta">
                {error}
              </p>
            )}
            {scenario === "budget" && booth && (
              <p className="text-meta">
                Caption budget used up. Your strip prints with clean photos.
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
                  {stage === "shooting"
                    ? "Capturing " + Math.min(frames.length + 1, count) + " of " + count
                    : booth
                      ? "Take 3 shots"
                      : "Take photo"}
                </Button>
              )}
            </div>
            {options}
            {data.captures[captureKey] && (
              <Disclosure title="Last kept capture">
                <Slip document={data.captures[captureKey]} />
              </Disclosure>
            )}
          </>
        )}
      </div>
    </Workspace>
  );
}
