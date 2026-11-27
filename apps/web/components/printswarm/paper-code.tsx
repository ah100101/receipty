"use client";
import { useSyncExternalStore } from "react";
import { QRCodeSVG } from "qrcode.react";

const subscribe = () => () => {};
export function PaperCode({ href, origin }: { href: string; origin: string }) {
  const browserOrigin = useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => origin,
  );
  return (
    <QRCodeSVG
      value={new URL(href, browserOrigin).href}
      size={58}
      marginSize={2}
      aria-hidden="true"
    />
  );
}
