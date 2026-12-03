"use client";
import { useRef } from "react";

/**
 * A photo with the short silent clip taken around it. Pressing it plays the moment. Pointing at it
 * plays it too, unless the person asks for reduced motion.
 */
export function MotionPhoto({ photoSrc, clipSrc, description }: { photoSrc: string; clipSrc: string; description: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const play = () => {
    // A browser may refuse to play until the person interacts. The photo stays on show.
    video.current?.play().catch((error: unknown) => {
      if (!(error instanceof DOMException)) throw error;
    });
  };
  return (
    <button
      type="button"
      className="motion-photo"
      aria-label={"Play the moment: " + description}
      onClick={play}
      onMouseEnter={() => {
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches) play();
      }}
    >
      <video
        ref={video}
        className="paper-photo"
        poster={photoSrc}
        src={clipSrc}
        muted
        playsInline
        preload="none"
        onEnded={(event) => {
          event.currentTarget.load();
        }}
      />
    </button>
  );
}
