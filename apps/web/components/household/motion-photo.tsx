"use client";
import { useRef } from "react";

/** A photo with the short silent clip taken around it. Pointing at it or tapping it plays the moment. */
export function MotionPhoto({ photoSrc, clipSrc, description }: { photoSrc: string; clipSrc: string; description: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const play = () => {
    // A browser may refuse to play until the person interacts. The photo stays on show.
    video.current?.play().catch((error: unknown) => {
      if (!(error instanceof DOMException)) throw error;
    });
  };
  return (
    <video
      ref={video}
      className="paper-photo"
      poster={photoSrc}
      src={clipSrc}
      aria-label={description}
      muted
      playsInline
      preload="none"
      onMouseEnter={play}
      onClick={play}
      onEnded={(event) => {
        event.currentTarget.load();
      }}
    />
  );
}
