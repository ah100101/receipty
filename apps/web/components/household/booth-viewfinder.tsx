"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Aperture, Flame, Heart, LoaderCircle, SwitchCamera, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { drawSquarePhoto, startMotion, type BoothFrame } from "@/lib/booth/film";
import type { startLiveProps } from "@/lib/booth/live-props";
import styles from "./booth.module.css";

export type CaptionTone = "Roast" | "Compliment";

export function CaptionMood({
  tone,
  onChange,
}: {
  tone: CaptionTone;
  onChange: (tone: CaptionTone) => void;
}) {
  return (
    <fieldset className={styles.segment}>
      <legend className="sr-only">Caption mood</legend>
      <div className={styles.segmentTrack}>
        <button type="button" aria-pressed={tone === "Roast"} onClick={() => onChange("Roast")}>
          <Flame aria-hidden="true" />
          Roast
        </button>
        <button
          type="button"
          aria-pressed={tone === "Compliment"}
          onClick={() => onChange("Compliment")}
        >
          <Heart aria-hidden="true" />
          Compliment
        </button>
      </div>
    </fieldset>
  );
}

function samplePhoto(pose: number, silly: boolean) {
  return "/booth/lemons-" + (pose + 1) + (silly ? "-silly" : "") + ".webp";
}
const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

export type BoothPreferences = { sample: boolean; silly: boolean; facing: "user" | "environment" };

export function BoothViewfinder({
  initial,
  mood,
  budgetUsed,
  settings,
  hasPrinters,
  onCapture,
}: {
  initial?: BoothPreferences;
  mood: ReactNode;
  budgetUsed: boolean;
  settings: ReactNode;
  hasPrinters: boolean;
  onCapture: (frames: BoothFrame[], notice: string, preferences: BoothPreferences) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const request = useRef(0);
  const sequence = useRef<AbortController | null>(null);
  const stopMotion = useRef<ReturnType<typeof startMotion>>(undefined);
  const liveProps = useRef<Awaited<ReturnType<typeof startLiveProps>>>(undefined);
  const [camera, setCamera] = useState<"starting" | "live" | "failed" | "sample">(
    initial?.sample ? "sample" : "starting",
  );
  const [facing, setFacing] = useState<"user" | "environment">(initial?.facing ?? "user");
  const [otherCamera, setOtherCamera] = useState<string>();
  const [silly, setSilly] = useState(initial?.silly ?? false);
  const [propsReady, setPropsReady] = useState(false);
  const [pose, setPose] = useState(0);
  const [tick, setTick] = useState<number | null>(null);
  const [shooting, setShooting] = useState(false);
  const [flash, setFlash] = useState(false);
  const [error, setError] = useState("");
  const release = useCallback(() => {
    request.current++;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);
  const startCamera = useCallback(
    async (direction: "user" | "environment", deviceId?: string) => {
      release();
      const id = request.current;
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException("No camera API", "NotSupportedError");
        const next = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: direction },
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        if (id !== request.current || !video.current) {
          next.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = next;
        video.current.srcObject = next;
        await video.current.play();
        if (id !== request.current) return;
        const track = next.getVideoTracks()[0];
        const actual = track.getSettings().facingMode;
        setFacing(actual === "user" || actual === "environment" ? actual : direction);
        setCamera("live");
        track.onended = () => {
          if (id !== request.current) return;
          sequence.current?.abort();
          setCamera("failed");
          setError("Camera disconnected.");
        };
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (id === request.current) {
            const others = devices.filter(
              (device) =>
                device.kind === "videoinput" &&
                device.deviceId &&
                device.deviceId !== track.getSettings().deviceId,
            );
            const facingLabel =
              (actual || direction) === "user" ? /back|rear|environment/i : /front|user|facetime/i;
            setOtherCamera(
              (others.find((device) => facingLabel.test(device.label)) ?? others[0])?.deviceId,
            );
          }
        } catch (reason) {
          // A browser that will not list its cameras has no Switch camera button.
          if (!(reason instanceof DOMException)) throw reason;
          if (id === request.current) setOtherCamera(undefined);
        }
      } catch (reason) {
        // The camera refuses with a DOMException. Anything else is a fault in this code.
        if (!(reason instanceof DOMException)) throw reason;
        if (id !== request.current) return;
        release();
        setCamera("failed");
        setError(
          reason instanceof DOMException && reason.name === "NotAllowedError"
            ? "Camera access is off."
            : "Camera unavailable.",
        );
      }
    },
    [release],
  );
  useEffect(() => {
    // The camera is the outside system this effect starts. Its state arrives from the camera's
    // promise, except on a browser with no camera API, where the start fails at once.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!initial?.sample) void startCamera(initial?.facing ?? "user");
    const interrupt = () => {
      if (document.hidden) sequence.current?.abort();
    };
    document.addEventListener("visibilitychange", interrupt);
    return () => {
      document.removeEventListener("visibilitychange", interrupt);
      sequence.current?.abort();
      sequence.current = null;
      stopMotion.current?.();
      release();
    };
  }, [startCamera, release, initial]);

  useEffect(() => {
    if (!silly || camera !== "live" || !video.current || !overlay.current) return;
    const controller = new AbortController();
    const source = video.current,
      layer = overlay.current;
    const fail = (reason: Error) => {
      if (controller.signal.aborted) return;
      sequence.current?.abort();
      setError(reason.message);
      setSilly(false);
    };
    import("@/lib/booth/live-props")
      .then(({ startLiveProps }) => startLiveProps(source, layer, controller.signal, fail))
      .then((session) => {
        if (!controller.signal.aborted) {
          liveProps.current = session;
          setPropsReady(true);
        }
      })
      .catch(() =>
        fail(new Error("Props couldn’t load. You can take a natural photo or try Silly again.")),
      );
    return () => {
      controller.abort();
      liveProps.current = undefined;
      setPropsReady(false);
    };
  }, [camera, silly]);

  async function shoot() {
    if (sequence.current) return;
    const controller = new AbortController();
    sequence.current = controller;
    const { signal } = controller;
    setShooting(true);
    setError("");
    let notice = "";
    const frames: BoothFrame[] = [];
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 720;
    liveProps.current?.lock();
    const paint = () => {
      if (!video.current || stream.current?.getVideoTracks()[0]?.readyState !== "live")
        throw new Error("Camera disconnected. Try the strip again.");
      drawSquarePhoto(canvas, video.current, silly ? overlay.current : undefined);
    };
    try {
      for (let index = 0; index < 3; index++) {
        setPose(index);
        if (index) liveProps.current?.next();
        for (let remaining = index === 0 ? 3 : 2; remaining > 0; remaining--) {
          setTick(remaining);
          if (remaining === 1 && camera === "live") {
            stopMotion.current = startMotion(canvas, paint, () => {
              notice = "Motion was unavailable for part of your strip. Your photos are saved.";
            });
          }
          await wait(1000);
          signal.throwIfAborted();
        }
        if (camera === "live") {
          liveProps.current?.paint();
          paint();
        }
        const src =
          camera === "sample" ? samplePhoto(index, silly) : canvas.toDataURL("image/jpeg", 0.88);
        frames.push({
          src,
          description:
            camera === "sample"
              ? "Sample lemon still life, pose " + (index + 1)
              : "Booth photo " + (index + 1),
        });
        setTick(null);
        setFlash(true);
        await wait(150);
        signal.throwIfAborted();
        setFlash(false);
        if (stopMotion.current) {
          await wait(490);
          signal.throwIfAborted();
          frames[index].motion = await stopMotion.current();
          stopMotion.current = undefined;
          signal.throwIfAborted();
        }
      }
      onCapture(frames, notice, { sample: camera === "sample", silly, facing });
    } catch (reason) {
      if (sequence.current === controller) {
        setError(
          signal.aborted
            ? "Strip interrupted. Take three new poses when you’re ready."
            : reason instanceof Error
              ? reason.message
              : "Capture failed. Try again.",
        );
      }
    } finally {
      stopMotion.current?.();
      stopMotion.current = undefined;
      if (sequence.current === controller) {
        sequence.current = null;
        liveProps.current?.unlock();
        setTick(null);
        setPose(0);
        setFlash(false);
        setShooting(false);
      }
    }
  }
  const hasPicture = camera === "live" || camera === "sample";
  const loadingProps = camera === "live" && silly && !propsReady;

  return (
    <section className={styles.booth} aria-label="Photo booth camera">
      <div className={styles.choices} inert={shooting}>
        {!budgetUsed && mood}
        <fieldset className={styles.segment} disabled={shooting}>
          <legend className="sr-only">Photo style</legend>
          <div className={styles.segmentTrack}>
            <button
              type="button"
              aria-pressed={!silly}
              onClick={() => {
                setSilly(false);
                setError("");
              }}
            >
              Nice
            </button>
            <button
              type="button"
              aria-pressed={silly}
              onClick={() => {
                setSilly(true);
                setError("");
              }}
              aria-busy={loadingProps || undefined}
            >
              {loadingProps && <LoaderCircle className="pending-spinner" aria-hidden="true" />}
              Silly
            </button>
          </div>
        </fieldset>
      </div>
      <div className={styles.stage}>
        <div className={styles.window}>
            <video
              autoPlay
              playsInline
              muted
              ref={video}
              aria-label="Live camera preview"
              data-mirror={facing === "user"}
              hidden={camera !== "live"}
            />
            {camera === "live" && silly && (
              <canvas
                ref={overlay}
                width={720}
                height={720}
                data-mirror={facing === "user"}
                aria-hidden="true"
              />
            )}
            {camera === "sample" && (
              <img
                src={samplePhoto(pose, silly)}
                alt="Sample lemon still life"
                width={640}
                height={640}
              />
            )}
            {!hasPicture && (
              <div className={styles.placeholder}>
                <Aperture size={46} strokeWidth={1.2} aria-hidden="true" />
                <p>Come as you are.</p>
                <span role="status">
                  {camera === "starting" ? "Allow your camera to join." : error}
                </span>
                <div className={styles.recovery}>
                  {camera === "failed" && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setCamera("starting");
                        setError("");
                        void startCamera(facing);
                      }}
                    >
                      Try camera again
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => {
                      release();
                      setCamera("sample");
                      setError("");
                    }}
                  >
                    Use sample frames
                  </Button>
                </div>
              </div>
            )}
            {hasPicture && (
              <div
                className={styles.markers}
                role="img"
                aria-label={shooting ? "Pose " + (pose + 1) + " of 3" : "Three photos per strip"}
              >
                {[0, 1, 2].map((index) => (
                  <Zap
                    key={index}
                    size={15}
                    aria-hidden="true"
                    data-complete={shooting && (index < pose || (flash && index === pose))}
                    fill="currentColor"
                  />
                ))}
              </div>
            )}
            <div className="sr-only" role="status" aria-atomic="true">
              {tick && "Pose " + (pose + 1) + " of 3 in " + tick}
            </div>
            {tick !== null && (
              <strong className={styles.number} aria-hidden="true">
                <span>{tick}</span>
              </strong>
            )}
            {flash && <div className={styles.flash} aria-hidden="true" />}
        </div>
      </div>
      {/* The camera's bar: the switch to the other camera, the shutter, then the print options. */}
      <div className={styles.controls}>
        <div>
          {camera === "live" && otherCamera && (
            <Button
              variant="outline"
              size="icon-lg"
              disabled={shooting}
              onClick={() => {
                setCamera("starting");
                setError("");
                void startCamera(facing === "user" ? "environment" : "user", otherCamera);
              }}
              aria-label="Switch camera"
            >
              <SwitchCamera aria-hidden="true" />
            </Button>
          )}
        </div>
        <button
          type="button"
          className="shutter"
          onClick={shoot}
          aria-label="Take 3 shots"
          aria-busy={shooting}
          disabled={!hasPicture || loadingProps || !hasPrinters || shooting}
        />
        <div inert={shooting}>{settings}</div>
      </div>
      <p className={styles.hint} role="status">
        {hasPicture && error
          ? error
          : !hasPrinters
            ? "Choose a printer in print settings."
            : budgetUsed
                ? "Caption allowance used. Photos only."
                : camera === "sample"
                  ? "Sample strip"
                  : "Three photos. One strip."}
      </p>
    </section>
  );
}
