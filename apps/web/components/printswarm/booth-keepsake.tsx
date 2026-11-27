"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Play, Pause } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PrintDocument } from "@/lib/prototype/print-document";
import styles from "./booth.module.css";

type Moment = { src?: string; description: string; caption?: string };

function momentsFrom(doc: PrintDocument) {
  const moments: Moment[] = [];
  for (const element of doc.elements) {
    if (element.type === "photo")
      moments.push({ src: element.src, description: element.description });
    if (element.type === "caption" && moments.length)
      moments[moments.length - 1].caption = element.text;
  }
  return moments;
}

async function downloadStrip(moments: Moment[], surface: HTMLElement) {
  const canvas = document.createElement("canvas");
  canvas.width = 576;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not prepare a photo download.");
  const theme = getComputedStyle(surface);
  const captionFont = "italic 26px " + theme.getPropertyValue("--booth-seriffont");
  context.font = captionFont;
  const captions = moments.map(({ caption }) => {
    const lines: string[] = [];
    for (const word of caption?.split(/\s+/) ?? []) {
      const last = lines.at(-1);
      if (last && context.measureText(last + " " + word).width <= 520)
        lines[lines.length - 1] += " " + word;
      else lines.push(word);
    }
    return lines;
  });
  const margin = 24,
    photoSize = 528;
  canvas.height = margin + moments.length * (photoSize + margin) + captions.flat().length * 34 + 40;
  context.fillStyle = theme.getPropertyValue("--booth-butter");
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.textAlign = "center";
  context.font = captionFont;
  let y = margin;
  for (const [index, photo] of moments.entries()) {
    if (photo.src) {
      const image = new Image();
      image.src = photo.src;
      await image.decode();
      const square = Math.min(image.naturalWidth, image.naturalHeight);
      context.drawImage(
        image,
        (image.naturalWidth - square) / 2,
        (image.naturalHeight - square) / 2,
        square,
        square,
        margin,
        y,
        photoSize,
        photoSize,
      );
    } else {
      context.fillStyle = theme.getPropertyValue("--booth-sage");
      context.fillRect(margin, y, photoSize, photoSize);
      context.fillStyle = theme.getPropertyValue("--booth-ink");
      context.fillText(photo.description, 288, y + photoSize / 2);
    }
    y += photoSize;
    context.fillStyle = theme.getPropertyValue("--booth-ink");
    for (const line of captions[index]) {
      y += 34;
      context.fillText(line, 288, y);
    }
    y += margin;
  }
  context.fillStyle = theme.getPropertyValue("--booth-rust");
  context.fillText("✿ ✿", 288, y + 14);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (result) => (result ? resolve(result) : reject(new Error("Could not export the photos."))),
      "image/png",
    ),
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "printswarm-keepsake.png";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BoothKeepsake({
  document: doc,
  clips = [],
  notice,
  access,
}: {
  document: PrintDocument;
  clips?: (string | null)[];
  notice?: string;
  access: string;
}) {
  const moments = momentsFrom(doc);
  const surface = useRef<HTMLDivElement>(null);
  const [animate, setAnimate] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [unplayable, setUnplayable] = useState<string[]>([]);
  const hasMotion = clips.some((clip) => clip && !unplayable.includes(clip));
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setAnimate(!preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);
  return (
    <div className={styles.keepsake} ref={surface}>
      <div className={styles.tools}>
        <Button
          variant="outline"
          disabled={exporting}
          onClick={async () => {
            if (!surface.current) return;
            try {
              setError("");
              setExporting(true);
              await downloadStrip(moments, surface.current);
            } catch (reason) {
              setError(
                reason instanceof Error ? reason.message : "The download failed. Try again.",
              );
            } finally {
              setExporting(false);
            }
          }}
        >
          <Download aria-hidden="true" />
          Download photos
        </Button>
        {hasMotion && (
          <Button variant="ghost" aria-pressed={animate} onClick={() => setAnimate(!animate)}>
            {animate ? <Pause /> : <Play />} Motion
          </Button>
        )}
      </div>
      <div className={styles.keepsakeStrip}>
        {moments.map((frame, index) => {
          const clip = clips[index];
          return (
            <figure key={index}>
              <div className={styles.moment}>
                {frame.src ? (
                  <img src={frame.src} alt={frame.description} width="528" height="528" />
                ) : (
                  <div className="frame-placeholder">{frame.description}</div>
                )}
                {animate && clip && !unplayable.includes(clip) && (
                  <video
                    src={clip}
                    poster={frame.src}
                    muted
                    loop
                    playsInline
                    autoPlay
                    aria-label={"Motion around photo " + (index + 1)}
                    onError={() => setUnplayable((items) => [...items, clip])}
                  />
                )}
              </div>
              {frame.caption && <figcaption>{frame.caption}</figcaption>}
            </figure>
          );
        })}
        <div className={styles.flowers} aria-hidden="true">
          ✿ ✿
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {(notice || unplayable.length > 0) && (
        <p className="text-meta">{notice || "Some moments are available as photos only."}</p>
      )}
      <p className="text-meta">{access}</p>
    </div>
  );
}
