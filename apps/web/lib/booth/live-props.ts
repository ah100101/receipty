import { FacePropAssignments, shuffledProps } from "./face-prop-assignments";
import { createHeadTracker, drawHeadProps } from "./head-props";

export async function startLiveProps(
  video: HTMLVideoElement,
  overlay: HTMLCanvasElement,
  signal: AbortSignal,
  onError: (error: Error) => void,
) {
  const context = overlay.getContext("2d");
  if (!context) throw new Error("This browser could not draw the props.");
  const tracker = await createHeadTracker();
  const order = shuffledProps();
  const assignments = new FacePropAssignments(order);
  const start = performance.now();
  let lockedIndex: number | undefined;
  let timer = 0;
  let lastFrame = -1;
  function currentIndex() {
    return Math.floor((performance.now() - start) / 3500) % order.length;
  }
  function paint() {
    if (video.videoWidth && video.readyState >= 2 && video.currentTime !== lastFrame) {
      const size = Math.min(video.videoWidth, video.videoHeight);
      const now = performance.now();
      const faces = tracker.detectForVideo(video, now).faceLandmarks.map((face) =>
        face.map((point) => ({
          ...point,
          x: (point.x * video.videoWidth - (video.videoWidth - size) / 2) / size,
          y: (point.y * video.videoHeight - (video.videoHeight - size) / 2) / size,
          z: (point.z * video.videoWidth) / size,
        })),
      );
      context!.clearRect(0, 0, overlay.width, overlay.height);
      for (const face of assignments.update(faces, now, order[lockedIndex ?? currentIndex()])) {
        drawHeadProps(context!, [face.landmarks], face.headProp);
      }
      lastFrame = video.currentTime;
    }
  }
  function release() {
    clearInterval(timer);
    tracker.close();
    context!.clearRect(0, 0, overlay.width, overlay.height);
  }
  if (signal.aborted) {
    release();
    return;
  }
  signal.addEventListener("abort", release, { once: true });
  timer = window.setInterval(() => {
    try {
      if (!document.hidden) paint();
    } catch {
      clearInterval(timer);
      onError(new Error("Live props stopped. Choose Nice or try Silly again."));
    }
  }, 80);
  return {
    lock() {
      lockedIndex = currentIndex();
    },
    unlock() {
      lockedIndex = undefined;
    },
    next() {
      lockedIndex = ((lockedIndex ?? currentIndex()) + 1) % order.length;
    },
    paint,
  };
}
