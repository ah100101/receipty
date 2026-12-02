"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Words for a state that moves on while the page is open, such as a delivery. When `state` changes,
 * the old words fade out as the new ones fade in, over 150 ms, as docs/design.md asks. Fades stay
 * with reduced motion. The words stay still when first shown.
 */
export function ChangingWords({ state, children }: { state: string; children: ReactNode }) {
  const [shown, setShown] = useState({ state, children });
  const [leaving, setLeaving] = useState<{ children: ReactNode }>();
  if (shown.state !== state) {
    setLeaving({ children: shown.children });
    setShown({ state, children });
  }
  const entering = useRef<HTMLSpanElement>(null);
  const leavingElement = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!leaving) return;
    // Script animations, unlike CSS ones, keep time inside a closed disclosure and so always finish.
    const timing = { duration: 150, easing: "ease-out" };
    const fadeIn = entering.current!.animate({ opacity: [0, 1] }, timing);
    const fadeOut = leavingElement.current!.animate({ opacity: [1, 0] }, { ...timing, fill: "forwards" });
    fadeOut.onfinish = () => setLeaving(undefined);
    // A newer change starts its own fades.
    return () => {
      fadeIn.cancel();
      fadeOut.cancel();
    };
  }, [leaving]);
  return (
    <span className="changing-words">
      <span ref={entering}>{children}</span>
      {leaving && (
        <span ref={leavingElement} aria-hidden="true">
          {leaving.children}
        </span>
      )}
    </span>
  );
}
