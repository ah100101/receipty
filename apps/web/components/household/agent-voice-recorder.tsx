"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export type VoiceInputPhase = "idle" | "starting" | "recording" | "transcribing";

const maximumVoiceRecordingMilliseconds = 120_000;
const deadlineWarningSeconds = 105;
const minimumVoiceRecordingMilliseconds = 350;
const maximumVoiceRecordingBytes = 3_000_000;
const targetAudioBitsPerSecond = 48_000;
const waveformSampleIntervalMilliseconds = 55;
const maximumWaveformSamples = 160;

const preferredAudioMimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"] as const;

function selectSupportedAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return preferredAudioMimeTypes.find((candidate) => MediaRecorder.isTypeSupported(candidate));
}

function createAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioContextCtor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return AudioContextCtor ? new AudioContextCtor() : null;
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

function measureNormalizedAmplitude(analyser: AnalyserNode, buffer: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buffer);
  let sumSquares = 0;
  for (let i = 0; i < buffer.length; i++) {
    const centered = (buffer[i] - 128) / 128;
    sumSquares += centered * centered;
  }
  const rms = Math.sqrt(sumSquares / buffer.length);
  if (rms < 0.012) return 0.06;
  return Math.min(0.95, Math.max(0.08, Math.pow(rms * 4.5, 0.72)));
}

function readCssToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function drawWaveformBars(canvas: HTMLCanvasElement, samples: readonly number[], muted: boolean): void {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const dpr = window.devicePixelRatio || 1;
  const targetWidth = Math.round(rect.width * dpr);
  const targetHeight = Math.round(rect.height * dpr);
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }
  const context = canvas.getContext("2d");
  if (!context) return;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, rect.width, rect.height);

  const barWidth = 2.5;
  const gap = 3.5;
  const step = barWidth + gap;
  const barCount = Math.max(8, Math.floor(rect.width / step));
  const midY = rect.height / 2;
  const maxBarHeight = Math.max(4, rect.height - 4);
  const activeColor = readCssToken(muted ? "--ink-muted" : "--ink") || "#1c1b18";
  const quietColor = readCssToken("--line-strong") || "#b9b2a3";

  const startX = rect.width - barCount * step + gap / 2;
  for (let i = 0; i < barCount; i++) {
    const sampleIndex = samples.length - barCount + i;
    const amplitude = sampleIndex >= 0 ? samples[sampleIndex] : 0;
    const barHeight = Math.max(3, amplitude * maxBarHeight);
    context.fillStyle = amplitude > 0.14 ? activeColor : quietColor;
    const x = startX + i * step;
    const y = midY - barHeight / 2;
    context.beginPath();
    if (typeof context.roundRect === "function") {
      context.roundRect(x, y, barWidth, barHeight, 1.5);
    } else {
      context.rect(x, y, barWidth, barHeight);
    }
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

export function useAgentVoiceInput({
  printerId,
  onTranscript,
  onError,
  onRestoreFocus,
}: {
  printerId: string;
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  onRestoreFocus: () => void;
}) {
  const supported = useSyncExternalStore(noopSubscribe, getVoiceCaptureSupportedSnapshot, () => false);
  const [phase, setPhase] = useState<VoiceInputPhase>("idle");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const phaseRef = useRef<VoiceInputPhase>("idle");
  const attemptIdRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const samplesRef = useRef<number[]>([]);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef(0);
  const elapsedTimerRef = useRef<number | null>(null);
  const maxDurationTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);
  const onRestoreFocusRef = useRef(onRestoreFocus);
  useEffect(() => {
    onTranscriptRef.current = onTranscript;
    onErrorRef.current = onError;
    onRestoreFocusRef.current = onRestoreFocus;
  }, [onTranscript, onError, onRestoreFocus]);

  const updatePhase = useCallback((next: VoiceInputPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const clearTimers = useCallback(() => {
    if (elapsedTimerRef.current !== null) {
      window.clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
    if (maxDurationTimerRef.current !== null) {
      window.clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
  }, []);

  const releaseHardware = useCallback(() => {
    clearTimers();
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // Recorder already stopped by browser or track teardown.
        }
      }
      recorderRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.onended = null;
        track.stop();
      }
      streamRef.current = null;
    }
    analyserRef.current = null;
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
    chunksRef.current = [];
  }, [clearTimers]);

  const cancel = useCallback(
    (restoreFocus = true) => {
      attemptIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      releaseHardware();
      samplesRef.current = [];
      setElapsedSeconds(0);
      updatePhase("idle");
      if (restoreFocus) onRestoreFocusRef.current();
    },
    [releaseHardware, updatePhase],
  );

  useEffect(() => {
    return () => {
      attemptIdRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      releaseHardware();
    };
  }, [releaseHardware]);

  const stopAndTranscribe = useCallback(() => {
    if (phaseRef.current !== "recording") return;
    const attemptId = attemptIdRef.current;
    const recorder = recorderRef.current;
    if (!recorder) {
      cancel(true);
      return;
    }

    const durationMs = performance.now() - startedAtRef.current;
    clearTimers();

    // Close AudioContext right away; keep tracks alive only for the ~20 ms MediaRecorder flush.
    analyserRef.current = null;
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }

    const stopPromise = new Promise<Blob>((resolve, reject) => {
      const mimeType = recorder.mimeType;
      recorder.onstop = () => {
        resolve(new Blob(chunksRef.current, mimeType ? { type: mimeType } : undefined));
      };
      recorder.onerror = () => {
        reject(new Error("Could not finish recording. Try again."));
      };
      try {
        if (recorder.state !== "inactive") recorder.stop();
        else resolve(new Blob(chunksRef.current, mimeType ? { type: mimeType } : undefined));
      } catch (error) {
        reject(error);
      }
    });

    updatePhase("transcribing");

    void (async () => {
      let blob: Blob;
      try {
        blob = await stopPromise;
      } catch {
        releaseHardware();
        if (attemptIdRef.current !== attemptId) return;
        updatePhase("idle");
        onErrorRef.current("Could not finish recording. Try again.");
        onRestoreFocusRef.current();
        return;
      }

      releaseHardware();
      if (attemptIdRef.current !== attemptId) return;

      if (durationMs < minimumVoiceRecordingMilliseconds || blob.size < 16) {
        updatePhase("idle");
        onErrorRef.current("Hold on a moment longer before stopping.");
        onRestoreFocusRef.current();
        return;
      }
      if (blob.size > maximumVoiceRecordingBytes) {
        updatePhase("idle");
        onErrorRef.current("That recording is too long. Keep voice messages under 2 minutes.");
        onRestoreFocusRef.current();
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const response = await fetch(`/api/printers/${printerId}/transcriptions`, {
          method: "POST",
          headers: {
            "Content-Type": blob.type || "application/octet-stream",
            "X-Transcription-Id": crypto.randomUUID(),
          },
          body: blob,
          signal: controller.signal,
        });
        if (attemptIdRef.current !== attemptId) return;

        let payload: { outcome?: string; text?: string; reason?: string } | null = null;
        try {
          payload = (await response.json()) as { outcome?: string; text?: string; reason?: string };
        } catch {
          payload = null;
        }
        if (attemptIdRef.current !== attemptId) return;

        abortControllerRef.current = null;
        samplesRef.current = [];
        setElapsedSeconds(0);
        updatePhase("idle");

        if (response.ok && payload?.outcome === "transcribed" && typeof payload.text === "string" && payload.text.trim()) {
          onTranscriptRef.current(payload.text.trim());
          return;
        }
        if (response.ok && payload?.outcome === "empty") {
          onErrorRef.current("No speech heard. Try again.");
          onRestoreFocusRef.current();
          return;
        }
        onErrorRef.current(payload?.reason || "Could not transcribe your voice. Try again.");
        onRestoreFocusRef.current();
      } catch (error) {
        if (attemptIdRef.current !== attemptId || controller.signal.aborted) return;
        abortControllerRef.current = null;
        samplesRef.current = [];
        setElapsedSeconds(0);
        updatePhase("idle");
        onErrorRef.current(error instanceof Error && error.name === "TypeError" ? "Could not reach the server. Check your connection and try again." : "Could not transcribe your voice. Try again.");
        onRestoreFocusRef.current();
      }
    })();
  }, [cancel, clearTimers, printerId, releaseHardware, updatePhase]);

  const stopAndTranscribeRef = useRef(stopAndTranscribe);
  useEffect(() => {
    stopAndTranscribeRef.current = stopAndTranscribe;
  }, [stopAndTranscribe]);

  /** Starts microphone capture directly inside the user click gesture (required on iOS Safari / PWA). */
  const startRecording = useCallback(() => {
    if (!supported || phaseRef.current !== "idle") return;
    const attemptId = ++attemptIdRef.current;
    onErrorRef.current("");
    updatePhase("starting");

    // Instantiate AudioContext synchronously during the tap gesture so iOS Safari does not lock it suspended.
    const audioContext = createAudioContext();
    audioContextRef.current = audioContext;

    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch (error) {
        if (audioContextRef.current === audioContext) {
          void audioContext?.close().catch(() => undefined);
          audioContextRef.current = null;
        }
        if (attemptIdRef.current !== attemptId) return;
        updatePhase("idle");
        onErrorRef.current(microphoneErrorMessage(error));
        return;
      }

      if (attemptIdRef.current !== attemptId) {
        for (const track of stream.getTracks()) track.stop();
        void audioContext?.close().catch(() => undefined);
        return;
      }

      streamRef.current = stream;

      try {
        if (audioContext) {
          if (audioContext.state === "suspended") await audioContext.resume().catch(() => undefined);
          const source = audioContext.createMediaStreamSource(stream);
          const analyser = audioContext.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.35;
          source.connect(analyser);
          analyserRef.current = analyser;
        }

        const mimeType = selectSupportedAudioMimeType();
        const options: MediaRecorderOptions = {
          ...(mimeType ? { mimeType } : {}),
          audioBitsPerSecond: targetAudioBitsPerSecond,
        };
        let recorder: MediaRecorder;
        try {
          recorder = new MediaRecorder(stream, options);
        } catch {
          recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        }

        chunksRef.current = [];
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunksRef.current.push(event.data);
        };
        recorder.onerror = () => {
          if (attemptIdRef.current !== attemptId) return;
          releaseHardware();
          updatePhase("idle");
          onErrorRef.current("Recording stopped unexpectedly. Try again.");
          onRestoreFocusRef.current();
        };

        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) {
          audioTrack.onended = () => {
            if (attemptIdRef.current !== attemptId || phaseRef.current !== "recording") return;
            releaseHardware();
            updatePhase("idle");
            onErrorRef.current("Microphone disconnected. Try again.");
            onRestoreFocusRef.current();
          };
        }

        recorderRef.current = recorder;
        samplesRef.current = [];
        startedAtRef.current = performance.now();
        setElapsedSeconds(0);
        recorder.start();
        updatePhase("recording");

        elapsedTimerRef.current = window.setInterval(() => {
          if (attemptIdRef.current !== attemptId) return;
          const seconds = Math.min(
            Math.floor(maximumVoiceRecordingMilliseconds / 1000),
            Math.floor((performance.now() - startedAtRef.current) / 1000),
          );
          setElapsedSeconds(seconds);
        }, 250);

        maxDurationTimerRef.current = window.setTimeout(() => {
          if (attemptIdRef.current === attemptId && phaseRef.current === "recording") {
            stopAndTranscribeRef.current();
          }
        }, maximumVoiceRecordingMilliseconds);
      } catch (error) {
        releaseHardware();
        if (attemptIdRef.current !== attemptId) return;
        updatePhase("idle");
        onErrorRef.current(microphoneErrorMessage(error));
      }
    })();
  }, [releaseHardware, supported, updatePhase]);

  return {
    supported,
    phase,
    active: phase === "recording" || phase === "transcribing",
    starting: phase === "starting",
    elapsedSeconds,
    analyserRef,
    samplesRef,
    startRecording,
    stopAndTranscribe,
    cancel,
  };
}

export function AgentVoiceComposer({
  phase,
  elapsedSeconds,
  analyserRef,
  samplesRef,
  onCancel,
  onConfirm,
}: {
  phase: "recording" | "transcribing";
  elapsedSeconds: number;
  analyserRef: React.RefObject<AnalyserNode | null>;
  samplesRef: React.RefObject<number[]>;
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
    const onKeyDown = (event: KeyboardEvent) => {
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
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel, onConfirm, phase]);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const muted = phase === "transcribing";

    const redraw = () => drawWaveformBars(canvas, samplesRef.current, muted);
    redraw();

    const resizeObserver = typeof ResizeObserver !== "undefined" ? new ResizeObserver(redraw) : null;
    resizeObserver?.observe(canvas);

    if (phase !== "recording") {
      return () => resizeObserver?.disconnect();
    }

    let animationFrameId = 0;
    let lastSampleAt = 0;
    let sampleBuffer: Uint8Array<ArrayBuffer> | null = null;

    const tick = (now: number) => {
      animationFrameId = window.requestAnimationFrame(tick);
      if (now - lastSampleAt < waveformSampleIntervalMilliseconds) return;
      lastSampleAt = now;
      const analyser = analyserRef.current;
      let amplitude = 0.06;
      if (analyser) {
        if (!sampleBuffer || sampleBuffer.length !== analyser.fftSize) {
          sampleBuffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }
        amplitude = measureNormalizedAmplitude(analyser, sampleBuffer);
      }
      const history = samplesRef.current;
      history.push(amplitude);
      if (history.length > maximumWaveformSamples) history.shift();
      drawWaveformBars(canvas, history, false);
    };

    animationFrameId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(animationFrameId);
      resizeObserver?.disconnect();
    };
  }, [analyserRef, phase, reducedMotion, samplesRef]);

  const transcribing = phase === "transcribing";
  const nearLimit = elapsedSeconds >= deadlineWarningSeconds;

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {transcribing ? "Transcribing voice recording" : "Recording voice message"}
      </span>
      <div className="agent-voice-track">
        {reducedMotion ? (
          <div className="agent-voice-reduced">
            <span className="agent-voice-bar-static" aria-hidden="true">
              <span style={{ height: 6 }} />
              <span style={{ height: 14 }} />
              <span style={{ height: 10 }} />
            </span>
            <span>{transcribing ? "Transcribing…" : "Listening"}</span>
          </div>
        ) : (
          <canvas ref={canvasRef} className="agent-voice-canvas" aria-hidden="true" />
        )}
        <span className="agent-voice-timer" data-deadline={nearLimit || undefined}>
          {formatElapsedSeconds(elapsedSeconds)}
        </span>
      </div>
      <div className="agent-voice-actions">
        <Button
          variant="ghost"
          size="icon"
          type="button"
          className="agent-voice-cancel"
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
          className="agent-voice-confirm"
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
