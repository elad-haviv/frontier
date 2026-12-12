/**
 * Stage 69: notifications on this device. Whether this browser can have them, turning them on and
 * off, and the Talk page's one-time offer.
 *
 * On iPhone and iPad a web page can only have notifications when it was opened from the Home
 * Screen (iOS 16.4 and later); in a Safari tab the offer says how to add it instead.
 */
import { useCallback, useEffect, useState } from "react";
import { api, type PushDevice } from "./api.ts";

export type Support =
  /** Can be turned on here. */
  | "ok"
  /** An iPhone or iPad in a browser tab: Frontier must be added to the Home Screen first. */
  | "home-screen"
  /** This browser has no notifications for web pages. */
  | "none";

interface Env {
  ua: string;
  touchPoints: number;
  standalone: boolean;
  hasPush: boolean;
}

const envNow = (): Env => ({
  ua: navigator.userAgent,
  touchPoints: navigator.maxTouchPoints ?? 0,
  standalone:
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true,
  hasPush: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
});

/** An iPhone, iPad or iPod; an iPad asking for the desktop site says Macintosh with touch. */
export const isApple = (e: Pick<Env, "ua" | "touchPoints">): boolean =>
  /iPhone|iPad|iPod/.test(e.ua) || (/Macintosh/.test(e.ua) && e.touchPoints > 1);

export function supportOf(e: Env): Support {
  if (isApple(e) && !e.standalone) return "home-screen";
  return e.hasPush ? "ok" : "none";
}

/** What the person sees the device as in Settings: "iPhone · Home Screen app", "Chrome on Mac". */
export function labelOf(e: Pick<Env, "ua" | "touchPoints" | "standalone">): string {
  const ua = e.ua;
  if (isApple(e)) {
    const kind = /iPhone/.test(ua) ? "iPhone" : /iPod/.test(ua) ? "iPod" : "iPad";
    return e.standalone ? `${kind} · Home Screen app` : `Safari on ${kind}`;
  }
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "A browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /Mac OS X|Macintosh/.test(ua)
      ? "Mac"
      : /Windows/.test(ua)
        ? "Windows"
        : /Linux/.test(ua)
          ? "Linux"
          : null;
  const name = os ? `${browser} on ${os}` : browser;
  return e.standalone ? `${name} · installed app` : name;
}

export const support = (): Support => supportOf(envNow());

/** "default" (not asked yet), "granted" or "denied"; "denied" too where there are none. */
export const permission = (): NotificationPermission =>
  "Notification" in window ? Notification.permission : "denied";

/** The service worker, or null when there is none (in `vite dev`, or switched off on the server). */
async function worker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const found = await navigator.serviceWorker.getRegistration("/");
  if (found?.active) return found;
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 8000)),
  ]);
}

const keyBytes = (base64url: string): Uint8Array => {
  const b64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

const sameKey = (a: ArrayBuffer | null, b: Uint8Array): boolean => {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

/** This browser's device on the server, found again by its subscription; null when it has none. */
export async function thisDevice(): Promise<PushDevice | null> {
  if (support() !== "ok" || permission() !== "granted") return null;
  const sub = await (await worker())?.pushManager.getSubscription();
  if (!sub) return null;
  return (await api.addPushDevice(sub.toJSON(), labelOf(envNow()))).device;
}

/**
 * Turns notifications on for this browser. Call it straight from a press: browsers (iPhone above
 * all) only ask for permission from one. Throws with a sentence to show when it cannot.
 */
export async function turnOn(): Promise<PushDevice> {
  if (support() !== "ok") throw new Error("This browser cannot show notifications from Frontier.");
  const asked = await Notification.requestPermission();
  if (asked !== "granted") {
    throw new Error(
      asked === "denied"
        ? "Notifications are blocked for Frontier. Settings › Notifications says how to allow them."
        : "Notifications were not turned on.",
    );
  }
  const reg = await worker();
  if (!reg)
    throw new Error("Notifications need Frontier's offline worker, which is not running here.");
  const key = keyBytes((await api.push()).key);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with other keys (the server's were changed) cannot be sent to.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key as BufferSource,
  });
  const { device } = await api.addPushDevice(sub.toJSON(), labelOf(envNow()));
  forgetOffer();
  return device;
}

/** Turns them off for this browser: the server forgets it, and the browser stops listening. */
export async function turnOff(id: string): Promise<void> {
  await api.removePushDevice(id);
  const sub = await (await worker())?.pushManager.getSubscription();
  await sub?.unsubscribe().catch(() => undefined);
}

// ---- The Talk page's offer ---------------------------------------------------------------------

const OFFER = "frontier.notifications.offer";

const offerAnswered = (): boolean => {
  try {
    return localStorage.getItem(OFFER) !== null;
  } catch {
    return true;
  }
};

/** Not now: the offer does not show again on this device. Settings can still turn them on. */
export function dismissOffer(): void {
  try {
    localStorage.setItem(OFFER, "dismissed");
  } catch {
    // Without storage it shows again next time, which does no harm.
  }
}

function forgetOffer(): void {
  try {
    localStorage.setItem(OFFER, "on");
  } catch {
    // As above.
  }
}

export type Offer =
  | { kind: "none" }
  | { kind: "ask" }
  | { kind: "home-screen" }
  | { kind: "on" }
  | { kind: "working" }
  | { kind: "failed"; message: string };

/**
 * The offer under the thinking dots: shown on a device that could have notifications, has not got
 * them, and was not answered Not now. It stays as "on" once turned on, until the page changes.
 */
export function useNotificationOffer(): {
  offer: Offer;
  accept: () => void;
  dismiss: () => void;
} {
  const [offer, setOffer] = useState<Offer>({ kind: "none" });
  useEffect(() => {
    let live = true;
    if (offerAnswered()) return;
    const s = support();
    if (s === "home-screen") setOffer({ kind: "home-screen" });
    else if (s === "ok" && permission() !== "denied") {
      void thisDevice().then(
        (d) => live && d === null && setOffer({ kind: "ask" }),
        () => undefined,
      );
    }
    return () => {
      live = false;
    };
  }, []);
  const accept = useCallback(() => {
    setOffer({ kind: "working" });
    turnOn().then(
      () => setOffer({ kind: "on" }),
      (err: unknown) =>
        setOffer({
          kind: "failed",
          message: err instanceof Error ? err.message : "Notifications were not turned on.",
        }),
    );
  }, []);
  const dismiss = useCallback(() => {
    dismissOffer();
    setOffer({ kind: "none" });
  }, []);
  return { offer, accept, dismiss };
}
