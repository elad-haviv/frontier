/**
 * Stage 66: the bar that takes the place of the Talk box during a voice call: the character's
 * picture with a ring that moves with whoever speaks, what is happening, the clock and rough cost,
 * and Mute, Hold to talk and End. Below it on a wide screen, a line to type into the call.
 */
import { Hand, Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "../nav.tsx";
import type { VoiceCall } from "./useVoiceCall.ts";
import "./voice.css";

/** Seconds as the call's clock shows them: 0:07, 12:40. */
export const callClock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** A rough cost: "about 3¢", "about $1.20". */
export const roughCost = (usd: number) =>
  usd < 0.995 ? `about ${Math.max(0, Math.round(usd * 100))}¢` : `about $${usd.toFixed(2)}`;

function Ring(p: { name: string; avatar: string | null; call: VoiceCall }) {
  const ring = useRef<HTMLSpanElement>(null);
  const { who, phase, remembering } = p.call.state;
  // The ring follows the sound, about every animation frame; nothing re-renders for it.
  useEffect(() => {
    if (phase !== "live") return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const tick = () => {
      const l = p.call.levels();
      const v = who === "you" ? l.you : who === "them" ? l.them : Math.max(l.you, l.them);
      ring.current?.style.setProperty("--level", String(Math.min(1, v * 1.6)));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, who, p.call]);
  const waiting = phase === "connecting" || remembering !== null;
  return (
    <span
      ref={ring}
      className={`voice-ring${who === "you" ? " is-you" : ""}${waiting ? " is-waiting" : ""}`}
      aria-hidden="true"
    >
      <span className="talk-avatar is-call">
        {p.avatar ? <img src={p.avatar} alt="" /> : (p.name.trim()[0] ?? "?").toUpperCase()}
      </span>
    </span>
  );
}

export function VoiceBar(p: { name: string; avatar: string | null; call: VoiceCall }) {
  const { state } = p.call;
  const [now, setNow] = useState(() => Date.now());
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (state.phase !== "live") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state.phase]);

  // M mutes, Esc ends, Space talks while Hold to talk is on: not while typing in a box.
  const { mute, end, press } = p.call;
  const hold = state.hold;
  useEffect(() => {
    if (state.phase !== "live" && state.phase !== "connecting") return;
    const typing = (e: KeyboardEvent) =>
      e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]");
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        end();
      } else if (typing(e)) return;
      else if (e.key === "m" || e.key === "M") mute();
      else if (e.key === " " && hold && !e.repeat) {
        e.preventDefault();
        press(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " " && hold && !typing(e)) press(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [state.phase, hold, mute, end, press]);

  if (state.phase === "failed" && state.error) {
    return (
      <div className="voice-bar is-problem" role="alert">
        <Ring name={p.name} avatar={p.avatar} call={p.call} />
        <p className="voice-problem">
          <strong>
            {state.error.kind === "mic"
              ? "Frontier can't hear you."
              : state.error.kind === "dropped"
                ? "The call dropped."
                : state.error.kind === "key"
                  ? "Voice needs a live voice key."
                  : "The call didn't start."}
          </strong>{" "}
          {state.error.kind === "dropped"
            ? "What was said is kept in the conversation."
            : state.error.kind === "mic"
              ? state.error.message.replace(/^Frontier can't hear you\. /, "")
              : state.error.message}
        </p>
        <span className="voice-buttons">
          {state.error.kind === "key" ? (
            <Link className="talk-pill is-main" to={state.error.href ?? "/settings/device/ai-keys"}>
              Add a key
            </Link>
          ) : (
            <button type="button" className="talk-pill is-main" onClick={() => void p.call.start()}>
              <Phone size={14} aria-hidden="true" />{" "}
              {state.error.kind === "dropped" ? "Call again" : "Try again"}
            </button>
          )}
          <button type="button" className="talk-pill" onClick={p.call.dismiss}>
            Close
          </button>
        </span>
      </div>
    );
  }

  const seconds = state.startedAt ? Math.max(0, (now - state.startedAt) / 1000) : 0;
  const usd = state.session ? (seconds / 60) * state.session.usdPerMinute : 0;
  const what =
    state.phase === "connecting"
      ? "Connecting…"
      : state.remembering
        ? `${p.name} is remembering…`
        : state.muted
          ? "Muted"
          : state.hold && !state.held
            ? state.who === "them"
              ? `${p.name} is speaking`
              : "Hold to talk"
            : state.who === "you"
              ? "You're speaking"
              : state.who === "them"
                ? `${p.name} is speaking`
                : "Listening";
  const meta =
    state.phase === "connecting"
      ? state.session
        ? `${state.session.voice.name} voice`
        : "Starting the call"
      : `${callClock(seconds)} · ${roughCost(usd)}${seconds >= 30 * 60 ? " · a long call" : ""}`;

  return (
    <div className="voice-wrap">
      <div className="voice-bar" aria-label={`Voice call with ${p.name}`}>
        <Ring name={p.name} avatar={p.avatar} call={p.call} />
        <div className="voice-state">
          <p className="voice-what" role="status" aria-live="polite">
            <span
              className={`voice-dot${state.who === "you" && !state.muted ? " is-rec" : ""}${
                state.phase === "live" ? "" : " is-off"
              }`}
              aria-hidden="true"
            />
            {what}
          </p>
          <p className="voice-meta">{meta}</p>
        </div>
        <span className="voice-buttons">
          <button
            type="button"
            className={`voice-button is-icon${state.muted ? " is-on" : ""}`}
            aria-pressed={state.muted}
            aria-label={state.muted ? "Unmute" : "Mute"}
            title={state.muted ? "Unmute (M)" : "Mute (M)"}
            onClick={p.call.mute}
          >
            {state.muted ? (
              <MicOff size={17} aria-hidden="true" />
            ) : (
              <Mic size={17} aria-hidden="true" />
            )}
          </button>
          {state.hold ? (
            <button
              type="button"
              className={`voice-button is-hold${state.held ? " is-on" : ""}`}
              aria-pressed={state.held}
              title="Hold to talk (Space). Tap here to go back to hands-free."
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                p.call.press(true);
              }}
              onPointerUp={() => p.call.press(false)}
              onPointerCancel={() => p.call.press(false)}
              onContextMenu={(e) => e.preventDefault()}
              onDoubleClick={p.call.toggleHold}
            >
              <Hand size={16} aria-hidden="true" />
              <span className="voice-label">{state.held ? "Talking" : "Hold"}</span>
            </button>
          ) : (
            <button
              type="button"
              className="voice-button"
              aria-pressed={false}
              title="Hold to talk, for noisy rooms (Space while on)"
              onClick={p.call.toggleHold}
            >
              <Hand size={16} aria-hidden="true" />
              <span className="voice-label">Hold to talk</span>
            </button>
          )}
          <button
            type="button"
            className="voice-button is-end"
            title="End the call (Esc)"
            onClick={p.call.end}
          >
            <PhoneOff size={16} aria-hidden="true" /> End
          </button>
        </span>
      </div>
      {state.hold && (
        <p className="voice-note">
          The microphone is open only while you hold.{" "}
          <button type="button" className="plain" onClick={p.call.toggleHold}>
            Go back to hands-free
          </button>
        </p>
      )}
      <form
        className="voice-type"
        onSubmit={(e) => {
          e.preventDefault();
          const text = typed.trim();
          if (!text || state.phase !== "live") return;
          p.call.type(text);
          setTyped("");
        }}
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={`Or type to ${p.name} during the call…`}
          aria-label={`Type to ${p.name} during the call`}
        />
        <button type="submit" className={`talk-send${typed.trim() ? "" : " is-idle"}`}>
          Say it
        </button>
      </form>
    </div>
  );
}

/** The microphone beside "Say it": starts a call, or says why it can't. */
export function CallButton(p: { name: string; onCall: () => void; disabled?: string }) {
  return (
    <button
      type="button"
      className="voice-call"
      aria-label={p.disabled ?? `Talk out loud with ${p.name}`}
      title={p.disabled ?? `Talk out loud with ${p.name} (a voice call)`}
      aria-disabled={p.disabled ? true : undefined}
      onClick={() => {
        if (!p.disabled) p.onCall();
      }}
    >
      <Mic size={18} aria-hidden="true" />
    </button>
  );
}
