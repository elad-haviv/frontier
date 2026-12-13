/**
 * This device › Notifications (stage 69): whether this browser is told when a character answers,
 * what the notification shows, a test, and every device of the person's that has them on.
 */
import { Share } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiFailure, type PushDevice } from "../../api.ts";
import { Icon } from "../../components/ui/Icon.tsx";
import { isApple, permission, support, thisDevice, turnOff, turnOn } from "../../notifications.ts";
import { Loading } from "../../components/ui/Loading.tsx";

const since = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

const messageOf = (err: unknown, fallback: string) =>
  err instanceof ApiFailure || err instanceof Error ? err.message : fallback;

export function Notifications() {
  const can = support();
  const [allowed, setAllowed] = useState(permission);
  const [devices, setDevices] = useState<PushDevice[] | null>(null);
  const [here, setHere] = useState<PushDevice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const mine = await thisDevice().catch(() => null);
      setHere(mine);
      setDevices((await api.push()).devices);
      setAllowed(permission());
    } catch (err) {
      setError(messageOf(err, "Your devices could not be read."));
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function act(work: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await work();
      if (done) setNote(done);
      await load();
    } catch (err) {
      setError(messageOf(err, "That did not work."));
      setAllowed(permission());
    } finally {
      setBusy(false);
    }
  }

  const change = (d: PushDevice, patch: { replies?: boolean; showText?: boolean }) =>
    void act(() => api.updatePushDevice(d.id, patch));

  const blocked = can === "ok" && allowed === "denied";
  const apple = isApple({ ua: navigator.userAgent, touchPoints: navigator.maxTouchPoints ?? 0 });

  return (
    <section className="settings-block notify-settings">
      <p className="muted">
        Frontier can tell this device when something you are waiting for is ready, even when you
        have left the page: for now, when a character answers you. Each device asks for itself.
      </p>

      {can === "home-screen" ? (
        <div className="install-card" role="note">
          <p>On iPhone and iPad, notifications only work in Frontier from your Home Screen.</p>
          <ol>
            <li>
              In Safari, press Share <Icon icon={Share} size="sm" />, then “Add to Home Screen”.
            </li>
            <li>Open Frontier from the new icon and log in.</li>
            <li>Come back here, or send a character a message, and turn them on.</li>
          </ol>
        </div>
      ) : can === "none" ? (
        <p className="notify-state">This browser cannot show notifications from web pages.</p>
      ) : blocked ? (
        <div className="install-card" role="note">
          <p className="notify-state is-off">Blocked on this device</p>
          <p className="muted">
            {apple
              ? "Open the iPhone's Settings › Notifications › Frontier, turn on Allow Notifications, then come back here."
              : "Allow notifications for this site from the icon beside the address bar, then reload this page."}
          </p>
        </div>
      ) : here ? (
        <>
          <p className="notify-state is-on">On for this device · {here.label}</p>
          <label className="check notify-check">
            <input
              type="checkbox"
              checked={here.replies}
              disabled={busy}
              onChange={(e) => change(here, { replies: e.target.checked })}
            />
            <span>
              Character replies
              <small>When a character answers and you are not looking at the conversation.</small>
            </span>
          </label>
          <label className="check notify-check">
            <input
              type="checkbox"
              checked={here.showText}
              disabled={busy}
              onChange={(e) => change(here, { showText: e.target.checked })}
            />
            <span>
              Show what they said
              <small>Off: it only says who answered, for a lock screen others can see.</small>
            </span>
          </label>
          <div className="actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void act(() => api.testPushDevice(here.id), "Sent. It should show in a moment.")
              }
            >
              Send a test
            </button>
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => void act(() => turnOff(here.id))}
            >
              Turn off on this device
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="notify-state">Off on this device</p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void act(turnOn, "Notifications are on for this device.")}
          >
            {busy ? "Turning on…" : "Turn on"}
          </button>
        </>
      )}

      <p aria-live="polite" className="notify-feedback">
        {note && <span>{note}</span>}
        {error && <span className="error">{error}</span>}
      </p>

      <h2>Devices with notifications on</h2>
      {devices === null ? (
        <Loading kind="form" label="Loading notifications" />
      ) : devices.length === 0 ? (
        <p className="muted">None yet. Turn them on from a conversation or here.</p>
      ) : (
        <ul className="notify-devices">
          {devices.map((d) => (
            <li key={d.id}>
              <span>
                {d.label} · since {since(d.addedAt)}
                {d.id === here?.id && <span className="muted"> (this one)</span>}
                {!d.replies && <span className="muted"> · replies off</span>}
              </span>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() =>
                  void act(() => (d.id === here?.id ? turnOff(d.id) : api.removePushDevice(d.id)))
                }
              >
                Turn off
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
