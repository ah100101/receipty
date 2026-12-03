"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Play, Pause } from "lucide-react";
import { Button } from "@/components/ui/button";
import styles from "./booth.module.css";
import { TextPlaceholder } from "./placeholders";

/** One of a keepsake's photos, with the clip around it and its caption. */
export type Moment = { photoSrc: string; clipSrc: string | null; description: string; caption: string | null };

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
    const image = new Image();
    image.src = photo.photoSrc;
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
  link.download = "receipty-keepsake.png";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * A booth keepsake: the colour photos, their clips when motion is on, the captions and a download.
 * `deleteControl` sits under the strip, in its column, for the person who may delete it.
 */
export function BoothKeepsake({
  moments,
  notice,
  access,
  deleteControl,
}: {
  moments: Moment[];
  notice: string;
  access: ReactNode;
  deleteControl: ReactNode;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [animate, setAnimate] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [unplayable, setUnplayable] = useState<string[]>([]);
  const hasMotion = moments.some((moment) => moment.clipSrc && !unplayable.includes(moment.clipSrc));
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
          pending={exporting}
          onClick={async () => {
            if (!surface.current) return;
            try {
              setError("");
              setExporting(true);
              await downloadStrip(moments, surface.current);
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : "The download failed. Try again.");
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
        {moments.map((moment, index) => (
          <figure key={moment.photoSrc}>
            <div className={styles.moment}>
              <img src={moment.photoSrc} alt={moment.description} width="528" height="528" />
              {animate && moment.clipSrc && !unplayable.includes(moment.clipSrc) && (
                <video
                  src={moment.clipSrc}
                  poster={moment.photoSrc}
                  muted
                  loop
                  playsInline
                  autoPlay
                  aria-label={"Motion around photo " + (index + 1)}
                  onError={() => setUnplayable((items) => [...items, moment.clipSrc!])}
                />
              )}
            </div>
            {moment.caption && <figcaption>{moment.caption}</figcaption>}
          </figure>
        ))}
        <div className={styles.flowers} aria-hidden="true">
          ✿ ✿
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {(notice || unplayable.length > 0 || moments.some((moment) => !moment.clipSrc)) && (
        <p className="text-meta">{notice || "Some moments are available as photos only."}</p>
      )}
      <p className="text-meta">{access}</p>
      {deleteControl && <div className="actions">{deleteControl}</div>}
    </div>
  );
}

/** The keepsake while it opens: the download, the captioned strip with its photos as blocks, and its note. */
export function KeepsakeSkeleton() {
  return (
    <div className={styles.keepsake} inert>
      <div className={styles.tools}>
        <Button variant="outline" disabled data-skeleton="">
          <Download />
          Download photos
        </Button>
      </div>
      <div className={styles.keepsakeStrip}>
        {["8em", "6em", "9em"].map((width) => (
          <figure key={width}>
            <div className={styles.moment}>
              <span className="placeholder" />
            </div>
            <figcaption>
              <TextPlaceholder width={width} />
            </figcaption>
          </figure>
        ))}
        <div className={styles.flowers} aria-hidden="true">
          ✿ ✿
        </div>
      </div>
      <p className="text-meta">
        <TextPlaceholder width="14em" />
      </p>
    </div>
  );
}
