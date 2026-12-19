"use client";
import { useEffect, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { turnOffNotificationsAction, turnOnNotificationsAction } from "@/lib/household/push-actions";
import { useOperation } from "./use-operation";

// The Account page's notification setting, for this browser or installed app only. The steps
// follow Next's progressive web app guide: https://nextjs.org/docs/app/guides/progressive-web-apps

type NotificationState =
  | { kind: "checking" }
  | { kind: "unsupported" }
  | { kind: "install-first" }
  | { kind: "blocked" }
  | { kind: "off" }
  | { kind: "on"; endpoint: string };

async function endpointDigestHex(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readNotificationState(registeredEndpointHashes: ReadonlySet<string>): Promise<NotificationState> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    // An iPhone or iPad shows notifications only from an app added to its Home Screen.
    const appleTouchDevice = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const installed = window.matchMedia("(display-mode: standalone)").matches;
    return { kind: appleTouchDevice && !installed ? "install-first" : "unsupported" };
  }
  if (Notification.permission === "denied") return { kind: "blocked" };
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return { kind: "off" };
  const hash = await endpointDigestHex(subscription.endpoint);
  return registeredEndpointHashes.has(hash) ? { kind: "on", endpoint: subscription.endpoint } : { kind: "off" };
}

/** The push key as the browser takes it: bytes, from the URL-safe Base64 the key pair is written in. */
function pushKeyBytes(base64Url: string) {
  const base64 = (base64Url + "=".repeat((4 - (base64Url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0));
}

export function NotificationsSetting({
  publicKey,
  registeredEndpointHashes,
}: {
  publicKey: string;
  registeredEndpointHashes: string[];
}) {
  const [state, setState] = useState<NotificationState>({ kind: "checking" });
  const { pending, run, feedback } = useOperation();
  const registeredKey = registeredEndpointHashes.join(",");
  useEffect(() => {
    let current = true;
    const ownedHashes = new Set(registeredKey ? registeredKey.split(",") : []);
    void readNotificationState(ownedHashes)
      .then((read) => {
        if (current) setState(read);
      })
      .catch(() => {
        if (current) setState({ kind: "off" });
      });
    return () => {
      current = false;
    };
  }, [registeredKey]);

  function turnOn() {
    run(async () => {
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      let subscription: PushSubscription;
      try {
        subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes(publicKey) });
      } catch (error) {
        // The person said no when the browser asked.
        if (Notification.permission === "denied") {
          setState({ kind: "blocked" });
          return;
        }
        throw error;
      }
      await turnOnNotificationsAction(subscription.toJSON());
      setState({ kind: "on", endpoint: subscription.endpoint });
    });
  }

  function turnOff(endpoint: string) {
    run(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
      await turnOffNotificationsAction(endpoint);
      setState({ kind: "off" });
    });
  }

  return (
    <>
      <p>Get a notification on this device when someone sends you a receipt.</p>
      {state.kind === "checking" && (
        <div>
          <Button variant="outline" disabled>
            <Bell aria-hidden />
            Turn on notifications
          </Button>
        </div>
      )}
      {state.kind === "install-first" && (
        <p className="text-meta">
          On iPhone and iPad, add Receipty to your Home Screen first: tap Share, then Add to Home Screen. Open it from there and turn
          notifications on.
        </p>
      )}
      {state.kind === "unsupported" && <p className="text-meta">This browser can’t show notifications.</p>}
      {state.kind === "blocked" && (
        <p className="text-meta">Notifications are blocked for Receipty. Allow them in this browser’s settings, then come back.</p>
      )}
      {state.kind === "off" && (
        <div>
          <Button variant="outline" pending={pending} onClick={turnOn}>
            <Bell aria-hidden />
            Turn on notifications
          </Button>
        </div>
      )}
      {state.kind === "on" && (
        <div className="row">
          <BellRing size={18} aria-hidden="true" />
          <span>On for this device</span>
          <Button variant="ghost" size="sm" pending={pending} onClick={() => turnOff(state.endpoint)}>
            Turn off
          </Button>
        </div>
      )}
      {feedback}
    </>
  );
}
