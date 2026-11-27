export type BoothFrame = { src: string; description: string; motion?: Blob };

export function drawSquarePhoto(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  overlay?: HTMLCanvasElement | null,
) {
  const context = canvas.getContext("2d");
  if (!video.videoWidth || video.readyState < 2 || !context)
    throw new Error("The camera lost its picture. Try the strip again.");
  const size = Math.min(video.videoWidth, video.videoHeight);
  context.drawImage(
    video,
    (video.videoWidth - size) / 2,
    (video.videoHeight - size) / 2,
    size,
    size,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  if (overlay) context.drawImage(overlay, 0, 0, canvas.width, canvas.height);
}

// The canvas stream contains the same square crop and props as the still, with no audio track.
export function startMotion(canvas: HTMLCanvasElement, paint: () => void, onFailure: () => void) {
  if (!canvas.captureStream || typeof MediaRecorder === "undefined") {
    onFailure();
    return;
  }
  let stream: MediaStream | undefined;
  try {
    paint();
    stream = canvas.captureStream(18);
    const recorder = new MediaRecorder(stream, { videoBitsPerSecond: 1_200_000 });
    const chunks: Blob[] = [];
    let timer = 0;
    const release = () => {
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const recording = new Promise<Blob | undefined>((resolve) => {
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recorder.onerror = () => {
        release();
        onFailure();
        resolve(undefined);
      };
      recorder.onstop = () => {
        release();
        const clip = new Blob(chunks, { type: recorder.mimeType });
        if (!clip.size) onFailure();
        resolve(clip.size ? clip : undefined);
      };
    });
    recorder.start();
    timer = window.setInterval(() => {
      try {
        paint();
      } catch {
        if (recorder.state === "recording") recorder.stop();
      }
    }, 55);
    return () => {
      if (recorder.state === "recording") recorder.stop();
      return recording;
    };
  } catch {
    stream?.getTracks().forEach((track) => track.stop());
    onFailure();
  }
}
