"use client";
import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { AudioLines, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AllowanceSnapshot } from "@/lib/agent/usage";

export type VoiceInputPhase = "idle" | "starting" | "recording" | "transcribing";

export const defaultMaximumVoiceRecordingMilliseconds = 120_000;
export const groupMessageMaximumVoiceRecordingMilliseconds = 90_000;

const deadlineWarningLeadMilliseconds = 15_000;
const minimumVoiceRecordingMilliseconds = 350;
const maximumVoiceRecordingBytes = 3_000_000;
const targetAudioBitsPerSecond = 48_000;
const waveformSampleIntervalMilliseconds = 55;
const maximumWaveformSamples = 160;
const preferredAudioMimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"] as const;

type TranscriptionApiResponse = {
  outcome?: string;
  text?: string;
  reason?: string;
  allowance?: AllowanceSnapshot;
};

function isAllowanceSnapshot(value: unknown): value is AllowanceSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.allowanceUsd === "number" &&
    typeof candidate.spentUsd === "number" &&
    typeof candidate.renewsAt === "string" &&
    typeof candidate.exhausted === "boolean"
  );
}

function selectSupportedAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return preferredAudioMimeTypes.find((candidate) => MediaRecorder.isTypeSupported(candidate));
}

function formatElapsedSeconds(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function microphoneErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError" || error.name === "SecurityError") {
      return "Microphone access is blocked. Allow it in your browser settings to use voice.";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "No microphone was found on this device.";
    }
    if (error.name === "NotReadableError" || error.name === "TrackStartError" || error.name === "AbortError") {
      return "The microphone is busy in another app. Close it and try again.";
    }
  }
  return "Could not start the microphone. Try again.";
}

function measureNormalizedAmplitude(analyser: AnalyserNode, timeDomainSamples: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(timeDomainSamples);
  let sumOfSquares = 0;
  for (let sampleIndex = 0; sampleIndex < timeDomainSamples.length; sampleIndex++) {
    const centeredSample = (timeDomainSamples[sampleIndex] - 128) / 128;
    sumOfSquares += centeredSample * centeredSample;
  }
  const rootMeanSquare = Math.sqrt(sumOfSquares / timeDomainSamples.length);
  if (rootMeanSquare < 0.012) return 0.06;
  return Math.min(0.95, Math.max(0.08, Math.pow(rootMeanSquare * 4.5, 0.72)));
}

function readRequiredCssToken(tokenName: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim();
  if (!value) throw new Error(`Missing required Paper Route CSS token: ${tokenName}`);
  return value;
}

function drawWaveformBars(canvas: HTMLCanvasElement, samples: readonly number[], muted: boolean): void {
  const canvasBounds = canvas.getBoundingClientRect();
  if (!canvasBounds.width || !canvasBounds.height) return;
  const devicePixelRatio = window.devicePixelRatio || 1;
  const backingWidth = Math.round(canvasBounds.width * devicePixelRatio);
  const backingHeight = Math.round(canvasBounds.height * devicePixelRatio);
  if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
    canvas.width = backingWidth;
    canvas.height = backingHeight;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  context.clearRect(0, 0, canvasBounds.width, canvasBounds.height);

  const barWidth = 2.5;
  const barGap = 3.5;
  const barPitchPixels = barWidth + barGap;
  const visibleBarCount = Math.max(8, Math.floor(canvasBounds.width / barPitchPixels));
  const centerY = canvasBounds.height / 2;
  const maximumBarHeight = Math.max(4, canvasBounds.height - 4);
  const activeColor = readRequiredCssToken(muted ? "--ink-muted" : "--ink");
  const quietColor = readRequiredCssToken("--line-strong");

  const startX = canvasBounds.width - visibleBarCount * barPitchPixels + barGap / 2;
  for (let barIndex = 0; barIndex < visibleBarCount; barIndex++) {
    const sampleIndex = samples.length - visibleBarCount + barIndex;
    const amplitude = sampleIndex >= 0 ? samples[sampleIndex] : 0;
    const barHeight = Math.max(3, amplitude * maximumBarHeight);
    context.fillStyle = amplitude > 0.14 ? activeColor : quietColor;
    context.beginPath();
    context.roundRect(startX + barIndex * barPitchPixels, centerY - barHeight / 2, barWidth, barHeight, 1.5);
    context.fill();
  }
}

const noopSubscribe = () => () => {};

function getVoiceCaptureSupportedSnapshot(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function getReducedMotionSnapshot(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

function closeAudioContextIfOpen(audioContext: AudioContext | null): void {
  if (audioContext && audioContext.state !== "closed") {
    void audioContext.close();
  }
}

export function useVoiceInput({
  printerId,
  maximumRecordingMilliseconds = defaultMaximumVoiceRecordingMilliseconds,
  onTranscript,
  onError,
  onAllowanceChange,
  onExhausted,
  onRestoreFocus,
}: {
  printerId: string;
  maximumRecordingMilliseconds?: number;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  onAllowanceChange?: (allowance: AllowanceSnapshot) => void;
  onExhausted?: (allowance?: AllowanceSnapshot) => void;
  onRestoreFocus: () => void;
}) {
  const supported = useSyncExternalStore(noopSubscribe, getVoiceCaptureSupportedSnapshot, () => false);
  const [phase, setPhase] = useState<VoiceInputPhase>("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const phaseRef = useRef<VoiceInputPhase>("idle");
  const activeAttemptIdRef = useRef(0);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const waveformSamplesRef = useRef<number[]>([]);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordingStartedAtRef = useRef(0);
  const transcriptionAbortControllerRef = useRef<AbortController | null>(null);
  const callbacksRef = useRef({ onTranscript, onError, onAllowanceChange, onExhausted, onRestoreFocus });

  useEffect(() => {
    callbacksRef.current = { onTranscript, onError, onAllowanceChange, onExhausted, onRestoreFocus };
  }, [onAllowanceChange, onError, onExhausted, onRestoreFocus, onTranscript]);

  const updatePhase = useCallback((nextPhase: VoiceInputPhase) => {
    phaseRef.current = nextPhase;
    setPhase(nextPhase);
  }, []);

  const releaseMicrophoneHardware = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch (error) {
          if (!(error instanceof DOMException)) throw error;
        }
      }
      mediaRecorderRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.onended = null;
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    analyserRef.current = null;
    closeAudioContextIfOpen(audioContextRef.current);
    audioContextRef.current = null;
    recordedChunksRef.current = [];
  }, []);

  const cancel = useCallback(
    (restoreFocus = true) => {
      activeAttemptIdRef.current += 1;
      transcriptionAbortControllerRef.current?.abort();
      transcriptionAbortControllerRef.current = null;
      releaseMicrophoneHardware();
      waveformSamplesRef.current = [];
      setElapsedSeconds(0);
      updatePhase("idle");
      if (restoreFocus) callbacksRef.current.onRestoreFocus();
    },
    [releaseMicrophoneHardware, updatePhase],
  );

  useEffect(() => {
    return () => {
      activeAttemptIdRef.current += 1;
      transcriptionAbortControllerRef.current?.abort();
      transcriptionAbortControllerRef.current = null;
      releaseMicrophoneHardware();
      waveformSamplesRef.current = [];
      phaseRef.current = "idle";
      setElapsedSeconds(0);
      setPhase("idle");
    };
  }, [releaseMicrophoneHardware]);

  const stopAndTranscribe = useCallback(() => {
    if (phaseRef.current !== "recording") return;
    const attemptId = activeAttemptIdRef.current;
    const recorder = mediaRecorderRef.current;
    if (!recorder) {
      cancel(true);
      return;
    }

    const recordingDurationMilliseconds = performance.now() - recordingStartedAtRef.current;
    analyserRef.current = null;
    closeAudioContextIfOpen(audioContextRef.current);
    audioContextRef.current = null;

    const finalizedAudioBlobPromise = new Promise<Blob>((resolve, reject) => {
      const mimeType = recorder.mimeType;
      const buildAudioBlob = () => new Blob(recordedChunksRef.current, mimeType ? { type: mimeType } : undefined);
      recorder.onstop = () => resolve(buildAudioBlob());
      recorder.onerror = () => reject(new Error("Could not finish recording. Try again."));
      try {
        if (recorder.state !== "inactive") recorder.stop();
        else resolve(buildAudioBlob());
      } catch (error) {
        reject(error);
      }
    });

    updatePhase("transcribing");

    void (async () => {
      let audioBlob: Blob;
      try {
        audioBlob = await finalizedAudioBlobPromise;
      } catch {
        releaseMicrophoneHardware();
        if (activeAttemptIdRef.current !== attemptId) return;
        updatePhase("idle");
        callbacksRef.current.onError("Could not finish recording. Try again.");
        callbacksRef.current.onRestoreFocus();
        return;
      }

      releaseMicrophoneHardware();
      if (activeAttemptIdRef.current !== attemptId) return;

      if (recordingDurationMilliseconds < minimumVoiceRecordingMilliseconds || audioBlob.size < 16) {
        updatePhase("idle");
        callbacksRef.current.onError("Hold on a moment longer before stopping.");
        callbacksRef.current.onRestoreFocus();
        return;
      }
      if (audioBlob.size > maximumVoiceRecordingBytes) {
        updatePhase("idle");
        callbacksRef.current.onError("That recording is too long. Try a shorter voice message.");
        callbacksRef.current.onRestoreFocus();
        return;
      }

      const abortController = new AbortController();
      transcriptionAbortControllerRef.current = abortController;

      try {
        const response = await fetch(`/api/printers/${printerId}/transcriptions`, {
          method: "POST",
          headers: {
            "Content-Type": audioBlob.type || "application/octet-stream",
            "X-Transcription-Id": crypto.randomUUID(),
          },
          body: audioBlob,
          signal: abortController.signal,
        });
        if (activeAttemptIdRef.current !== attemptId) return;

        const isJsonResponse = response.headers.get("content-type")?.includes("application/json") ?? false;
        const transcriptionResponse = isJsonResponse ? ((await response.json()) as TranscriptionApiResponse) : null;
        if (activeAttemptIdRef.current !== attemptId) return;

        transcriptionAbortControllerRef.current = null;
        waveformSamplesRef.current = [];
        setElapsedSeconds(0);
        updatePhase("idle");

        const updatedAllowance = isAllowanceSnapshot(transcriptionResponse?.allowance)
          ? transcriptionResponse.allowance
          : undefined;

        if (
          response.ok &&
          transcriptionResponse?.outcome === "transcribed" &&
          typeof transcriptionResponse.text === "string" &&
          transcriptionResponse.text.trim()
        ) {
          callbacksRef.current.onTranscript(transcriptionResponse.text.trim());
          if (updatedAllowance) callbacksRef.current.onAllowanceChange?.(updatedAllowance);
          return;
        }
        if (response.ok && transcriptionResponse?.outcome === "empty") {
          if (updatedAllowance) callbacksRef.current.onAllowanceChange?.(updatedAllowance);
          callbacksRef.current.onError("No speech heard. Try again.");
          callbacksRef.current.onRestoreFocus();
          return;
        }
        if (response.status === 429 || transcriptionResponse?.outcome === "exhausted") {
          if (updatedAllowance) callbacksRef.current.onAllowanceChange?.(updatedAllowance);
          callbacksRef.current.onExhausted?.(updatedAllowance);
          callbacksRef.current.onError(
            transcriptionResponse?.reason || "This printer's AI allowance is used up for the month.",
          );
          callbacksRef.current.onRestoreFocus();
          return;
        }
        callbacksRef.current.onError(transcriptionResponse?.reason || "Could not transcribe your voice. Try again.");
        callbacksRef.current.onRestoreFocus();
      } catch (error) {
        if (activeAttemptIdRef.current !== attemptId || abortController.signal.aborted) return;
        transcriptionAbortControllerRef.current = null;
        waveformSamplesRef.current = [];
        setElapsedSeconds(0);
        updatePhase("idle");
        callbacksRef.current.onError(
          error instanceof Error && error.name === "TypeError"
            ? "Could not reach the server. Check your connection and try again."
            : "Could not transcribe your voice. Try again.",
        );
        callbacksRef.current.onRestoreFocus();
      }
    })();
  }, [cancel, printerId, releaseMicrophoneHardware, updatePhase]);

  const handleRecordingDurationLimitReached = useEffectEvent(() => {
    stopAndTranscribe();
  });

  useEffect(() => {
    if (phase !== "recording") return;
    const elapsedIntervalId = window.setInterval(() => {
      const nextElapsedSeconds = Math.min(
        Math.floor(maximumRecordingMilliseconds / 1000),
        Math.floor((performance.now() - recordingStartedAtRef.current) / 1000),
      );
      setElapsedSeconds(nextElapsedSeconds);
    }, 250);
    const maxDurationTimeoutId = window.setTimeout(handleRecordingDurationLimitReached, maximumRecordingMilliseconds);
    return () => {
      window.clearInterval(elapsedIntervalId);
      window.clearTimeout(maxDurationTimeoutId);
    };
  }, [maximumRecordingMilliseconds, phase]);

  const startRecording = useCallback(() => {
    if (!supported || phaseRef.current !== "idle") return;
    const attemptId = ++activeAttemptIdRef.current;
    callbacksRef.current.onError("");
    updatePhase("starting");

    // Create AudioContext synchronously inside the tap gesture so iOS Safari keeps it unlockable.
    const audioContext = typeof window !== "undefined" && window.AudioContext ? new window.AudioContext() : null;
    audioContextRef.current = audioContext;

    void (async () => {
      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (error) {
        if (audioContextRef.current === audioContext) {
          closeAudioContextIfOpen(audioContext);
          audioContextRef.current = null;
        }
        if (activeAttemptIdRef.current !== attemptId) return;
        updatePhase("idle");
        callbacksRef.current.onError(microphoneErrorMessage(error));
        return;
      }

      if (activeAttemptIdRef.current !== attemptId) {
        for (const track of mediaStream.getTracks()) track.stop();
        closeAudioContextIfOpen(audioContext);
        return;
      }

      mediaStreamRef.current = mediaStream;

      try {
        if (audioContext) {
          if (audioContext.state === "suspended") await audioContext.resume();
          const sourceNode = audioContext.createMediaStreamSource(mediaStream);
          const analyserNode = audioContext.createAnalyser();
          analyserNode.fftSize = 1024;
          analyserNode.smoothingTimeConstant = 0.35;
          sourceNode.connect(analyserNode);
          analyserRef.current = analyserNode;
        }

        const mimeType = selectSupportedAudioMimeType();
        const recorderOptions: MediaRecorderOptions = {
          ...(mimeType ? { mimeType } : {}),
          audioBitsPerSecond: targetAudioBitsPerSecond,
        };
        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(mediaStream, recorderOptions);
        } catch (error) {
          if (!(error instanceof DOMException)) throw error;
          recorder = mimeType ? new MediaRecorder(mediaStream, { mimeType }) : new MediaRecorder(mediaStream);
        }

        recordedChunksRef.current = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) recordedChunksRef.current.push(event.data);
        };
        recorder.onerror = () => {
          if (activeAttemptIdRef.current !== attemptId) return;
          releaseMicrophoneHardware();
          updatePhase("idle");
          callbacksRef.current.onError("Recording stopped unexpectedly. Try again.");
          callbacksRef.current.onRestoreFocus();
        };

        const primaryAudioTrack = mediaStream.getAudioTracks()[0];
        if (primaryAudioTrack) {
          primaryAudioTrack.onended = () => {
            if (activeAttemptIdRef.current !== attemptId || phaseRef.current !== "recording") return;
            releaseMicrophoneHardware();
            updatePhase("idle");
            callbacksRef.current.onError("Microphone disconnected. Try again.");
            callbacksRef.current.onRestoreFocus();
          };
        }

        mediaRecorderRef.current = recorder;
        waveformSamplesRef.current = [];
        recordingStartedAtRef.current = performance.now();
        setElapsedSeconds(0);
        recorder.start();
        updatePhase("recording");
      } catch (error) {
        releaseMicrophoneHardware();
        if (activeAttemptIdRef.current !== attemptId) return;
        updatePhase("idle");
        callbacksRef.current.onError(microphoneErrorMessage(error));
      }
    })();
  }, [releaseMicrophoneHardware, supported, updatePhase]);

  const deadlineWarningSeconds = Math.max(
    0,
    Math.floor((maximumRecordingMilliseconds - deadlineWarningLeadMilliseconds) / 1000),
  );

  return {
    supported,
    phase,
    active: phase === "recording" || phase === "transcribing",
    busy: phase !== "idle",
    starting: phase === "starting",
    elapsedSeconds,
    deadlineWarningSeconds,
    analyserRef,
    waveformSamplesRef,
    startRecording,
    stopAndTranscribe,
    cancel,
  };
}

export function VoiceComposer({
  phase,
  elapsedSeconds,
  deadlineWarningSeconds,
  analyserRef,
  waveformSamplesRef,
  onCancel,
  onConfirm,
}: {
  phase: "recording" | "transcribing";
  elapsedSeconds: number;
  deadlineWarningSeconds: number;
  analyserRef: React.RefObject<AnalyserNode | null>;
  waveformSamplesRef: React.RefObject<number[]>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);

  useEffect(() => {
    if (phase === "recording") confirmButtonRef.current?.focus();
  }, [phase]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      } else if (
        event.key === "Enter" &&
        phase === "recording" &&
        !event.shiftKey &&
        !event.isComposing &&
        !(event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCancel, onConfirm, phase]);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const muted = phase === "transcribing";

    const redraw = () => drawWaveformBars(canvas, waveformSamplesRef.current, muted);
    redraw();

    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(redraw) : null;
    resizeObserver?.observe(canvas);

    if (phase !== "recording") {
      return () => resizeObserver?.disconnect();
    }

    let animationFrameId = 0;
    let lastSampledAt = 0;
    let timeDomainSamples: Uint8Array<ArrayBuffer> | null = null;

    const sampleAndRenderFrame = (timestamp: number) => {
      animationFrameId = window.requestAnimationFrame(sampleAndRenderFrame);
      if (timestamp - lastSampledAt < waveformSampleIntervalMilliseconds) return;
      lastSampledAt = timestamp;
      const analyser = analyserRef.current;
      let amplitude = 0.06;
      if (analyser) {
        if (!timeDomainSamples || timeDomainSamples.length !== analyser.fftSize) {
          timeDomainSamples = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }
        amplitude = measureNormalizedAmplitude(analyser, timeDomainSamples);
      }
      const sampleHistory = waveformSamplesRef.current;
      sampleHistory.push(amplitude);
      if (sampleHistory.length > maximumWaveformSamples) sampleHistory.shift();
      drawWaveformBars(canvas, sampleHistory, false);
    };

    animationFrameId = window.requestAnimationFrame(sampleAndRenderFrame);
    return () => {
      window.cancelAnimationFrame(animationFrameId);
      resizeObserver?.disconnect();
    };
  }, [analyserRef, phase, reducedMotion, waveformSamplesRef]);

  const transcribing = phase === "transcribing";
  const nearRecordingLimit = elapsedSeconds >= deadlineWarningSeconds;

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {transcribing
          ? "Transcribing voice recording"
          : nearRecordingLimit
            ? "15 seconds remaining in voice recording"
            : "Recording voice message"}
      </span>
      <div className="voice-track">
        {reducedMotion ? (
          <div className="voice-reduced text-body">
            <AudioLines size={16} className="text-ink-muted" aria-hidden="true" />
            <span>{transcribing ? "Transcribing…" : "Listening"}</span>
          </div>
        ) : (
          <canvas ref={canvasRef} className="voice-canvas" aria-hidden="true" />
        )}
        <span className="voice-timer text-meta" data-deadline={nearRecordingLimit || undefined}>
          {formatElapsedSeconds(elapsedSeconds)}
        </span>
      </div>
      <div className="voice-actions">
        <Button
          variant="ghost"
          size="icon"
          type="button"
          className="voice-cancel"
          aria-label={transcribing ? "Cancel transcription" : "Cancel voice recording"}
          title="Cancel"
          onClick={onCancel}
        >
          <X aria-hidden="true" />
        </Button>
        <Button
          ref={confirmButtonRef}
          size="icon"
          type="button"
          className="voice-confirm"
          pending={transcribing}
          aria-label={transcribing ? "Transcribing" : "Stop and transcribe"}
          title={transcribing ? "Transcribing" : "Stop and transcribe"}
          onClick={onConfirm}
        >
          <Check aria-hidden="true" />
        </Button>
      </div>
    </>
  );
}
