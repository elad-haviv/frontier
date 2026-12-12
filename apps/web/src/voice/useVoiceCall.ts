/**
 * Stage 66: a voice call with a character, as the Talk page sees it: what state it is in, who is
 * speaking, what is being said now, and each exchange saved into the conversation once it ends.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceSession } from "@frontier/schema";
import { api, ApiFailure, type CharacterTalk } from "../api.ts";
import { micProblem } from "./audio.ts";
import { type LinkEvent, makeLink, type VoiceLink } from "./links.ts";

export type CallPhase = "off" | "connecting" | "live" | "failed";

/** One exchange: what the person said and what the character answered. */
export interface Exchange {
  key: number;
  said: string;
  answer: string;
  cut: boolean;
  at: string;
  /** Saved and checked against the entries: it then shows as part of the conversation. */
  state: "live" | "checking" | "unsaved";
}

export interface CallState {
  phase: CallPhase;
  who: "you" | "them" | null;
  /** The character is looking something up. */
  remembering: string | null;
  muted: boolean;
  /** Hold to talk: the microphone is open only while held. */
  hold: boolean;
  held: boolean;
  startedAt: number | null;
  session: VoiceSession | null;
  /** The exchanges not yet part of the saved conversation, the live one last. */
  exchanges: Exchange[];
  error: { kind: "key" | "mic" | "dropped" | "other"; message: string; href?: string } | null;
  /** How long the last call lasted and roughly what it cost, once it ends. */
  ended: { seconds: number; usd: number } | null;
}

const OFF: CallState = {
  phase: "off",
  who: null,
  remembering: null,
  muted: false,
  hold: false,
  held: false,
  startedAt: null,
  session: null,
  exchanges: [],
  error: null,
  ended: null,
};

/** Joins what was heard: some providers send pieces, some all of it so far each time. */
export function joinHeard(before: string, text: string, final: boolean): string {
  if (final && text.trim() !== "") return text.trim();
  if (before !== "" && text.startsWith(before)) return text;
  return before + text;
}

export function useVoiceCall(o: {
  path: string;
  talk: CharacterTalk | null;
  onSaved: (talk: CharacterTalk) => void;
  /** Stage 70: kept to canon (the default), or free to improvise beyond the entries. */
  free?: boolean;
}) {
  const [state, setState] = useState<CallState>(OFF);
  /** The state as last drawn, for timers and events that read it. */
  const now = useRef(state);
  now.current = state;
  const link = useRef<VoiceLink | null>(null);
  const talkId = useRef<string | null>(o.talk?.id ?? null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const keyCount = useRef(0);
  const onSaved = useRef(o.onSaved);
  const free = useRef(o.free ?? false);
  free.current = o.free ?? false;
  onSaved.current = o.onSaved;
  const started = useRef<{ at: number; session: VoiceSession } | null>(null);

  useEffect(() => {
    if (state.phase === "off") talkId.current = o.talk?.id ?? null;
  }, [o.talk?.id, state.phase]);

  const change = (f: (s: CallState) => CallState) => setState(f);

  /** Saves an exchange into the conversation, one after another so the first one's talk is used. */
  const save = useCallback(
    (ex: Exchange) => {
      if (ex.said.trim() === "" && ex.answer.trim() === "") {
        change((s) => ({ ...s, exchanges: s.exchanges.filter((x) => x.key !== ex.key) }));
        return;
      }
      change((s) => ({
        ...s,
        exchanges: s.exchanges.map((x) => (x.key === ex.key ? { ...ex, state: "checking" } : x)),
      }));
      saving.current = saving.current.then(async () => {
        try {
          const r = await api.voiceTurn(
            o.path,
            talkId.current,
            ex.said,
            ex.answer,
            ex.cut,
            ex.at,
            free.current,
          );
          talkId.current = r.talk.id;
          onSaved.current(r.talk);
          change((s) => ({ ...s, exchanges: s.exchanges.filter((x) => x.key !== ex.key) }));
        } catch {
          change((s) => ({
            ...s,
            exchanges: s.exchanges.map((x) => (x.key === ex.key ? { ...x, state: "unsaved" } : x)),
          }));
        }
      });
    },
    [o.path],
  );

  const fresh = (): Exchange => ({
    key: ++keyCount.current,
    said: "",
    answer: "",
    cut: false,
    at: new Date().toISOString(),
    state: "live",
  });

  /** Ends the live exchange (the reply is done, or was cut off) and saves it. */
  const close = useCallback(
    (cut: boolean) => {
      const live = now.current.exchanges.at(-1);
      if (!live || live.state !== "live" || live.answer === "") return;
      setState((s) => ({
        ...s,
        exchanges: [...s.exchanges.map((x) => (x.key === live.key ? { ...x, cut } : x)), fresh()],
      }));
      // Late words of the person's (some providers write them down after the reply) still count.
      setTimeout(() => {
        const latest = now.current.exchanges.find((x) => x.key === live.key);
        if (latest?.state === "live") save(latest);
      }, 700);
    },
    [save],
  );

  const onEvent = useCallback(
    (e: LinkEvent) => {
      switch (e.type) {
        case "ready":
          change((s) =>
            s.phase === "connecting"
              ? { ...s, phase: "live", startedAt: Date.now(), exchanges: [fresh()] }
              : s,
          );
          if (started.current) started.current.at = Date.now();
          break;
        case "heard":
          change((s) => {
            const xs = [...s.exchanges];
            // Words that come just after a reply ends belong to the exchange that ended.
            const closing = xs.at(-2);
            const live = xs.at(-1);
            const into =
              live && live.said === "" && live.answer === "" && closing?.state === "live"
                ? xs.length - 2
                : xs.length - 1;
            const target = xs[into];
            if (!target) return s;
            xs[into] = { ...target, said: joinHeard(target.said, e.text, e.final) };
            return { ...s, exchanges: xs };
          });
          break;
        case "said":
          change((s) => {
            const xs = [...s.exchanges];
            const live = xs.at(-1);
            if (!live) return s;
            xs[xs.length - 1] = { ...live, answer: live.answer + e.text };
            return { ...s, exchanges: xs, remembering: null };
          });
          break;
        case "speaking":
          change((s) => ({ ...s, who: e.who }));
          break;
        case "interrupted":
          change((s) => ({ ...s, who: "you" }));
          close(true);
          break;
        case "replied":
          close(false);
          break;
        case "look-up":
          change((s) => ({ ...s, remembering: e.topic || "something" }));
          void api.voiceLookUp(o.path, e.topic || "something").then(
            (r) => link.current?.answer(e.id, e.name, r.text),
            () => link.current?.answer(e.id, e.name, "Nothing more comes to mind about that."),
          );
          break;
        case "error":
          change((s) =>
            s.phase === "connecting"
              ? { ...s, phase: "failed", error: { kind: "other", message: e.message } }
              : s,
          );
          break;
        case "closed":
          change((s) =>
            s.phase === "live" || s.phase === "connecting"
              ? {
                  ...s,
                  phase: "failed",
                  who: null,
                  error: { kind: "dropped", message: "The call dropped. What was said is kept." },
                }
              : s,
          );
          finish(true);
          break;
      }
    },
    [close, o.path],
  );

  /** Stops the link, logs the call's length, and saves what is still open. */
  const finish = useCallback(
    (dropped: boolean) => {
      link.current?.stop();
      link.current = null;
      const call = started.current;
      started.current = null;
      const seconds = call ? Math.round((Date.now() - call.at) / 1000) : 0;
      const s = now.current;
      const open = s.exchanges.filter(
        (x) => x.state === "live" && (x.said.trim() !== "" || x.answer.trim() !== ""),
      );
      setState((st) => ({
        ...st,
        ...(dropped ? {} : { phase: "off" as const, error: null }),
        who: null,
        remembering: null,
        held: false,
        ended: call ? { seconds, usd: (seconds / 60) * call.session.usdPerMinute } : st.ended,
        exchanges: st.exchanges.filter(
          (x) => x.state !== "live" || open.some((y) => y.key === x.key),
        ),
      }));
      for (const x of open) save({ ...x, cut: x === open.at(-1) && s.who === "them" });
      if (call) {
        void api
          .voiceEnd(o.path, call.session.call, call.session.model, seconds)
          .catch(() => undefined);
      }
    },
    [o.path, save],
  );

  const start = useCallback(async () => {
    if (link.current) return;
    setState({ ...OFF, phase: "connecting" });
    let session: VoiceSession;
    try {
      session = await api.voiceSession(o.path, undefined, free.current);
    } catch (err) {
      const key = err instanceof ApiFailure && /ai_key/.test(err.code);
      setState({
        ...OFF,
        phase: "failed",
        error: {
          kind: key ? "key" : "other",
          message: err instanceof Error ? err.message : "The call could not start.",
          ...(err instanceof ApiFailure && err.href ? { href: err.href } : {}),
        },
      });
      return;
    }
    started.current = { at: Date.now(), session };
    setState((s) => ({ ...s, session }));
    const l = makeLink({ session, on: (e) => onEvent(e) });
    link.current = l;
    try {
      await l.start();
    } catch (err) {
      l.stop();
      link.current = null;
      started.current = null;
      const mic =
        err instanceof Error &&
        /NotAllowed|NotFound|NotReadable|Security|Overconstrained/.test(err.name);
      setState({
        ...OFF,
        phase: "failed",
        session,
        error: {
          kind: mic ? "mic" : "other",
          message: mic
            ? micProblem(err)
            : err instanceof Error
              ? err.message
              : "The call could not start.",
        },
      });
    }
  }, [o.path, onEvent]);

  const end = useCallback(() => finish(false), [finish]);
  const dismiss = useCallback(() => setState((s) => ({ ...s, phase: "off", error: null })), []);

  const mute = useCallback(() => {
    setState((s) => {
      const muted = !s.muted;
      link.current?.listen(!muted && (!s.hold || s.held));
      return { ...s, muted };
    });
  }, []);
  const toggleHold = useCallback(() => {
    setState((s) => {
      const hold = !s.hold;
      link.current?.listen(!s.muted && !hold);
      return { ...s, hold, held: false };
    });
  }, []);
  const press = useCallback((down: boolean) => {
    setState((s) => {
      if (!s.hold) return s;
      link.current?.listen(!s.muted && down);
      return { ...s, held: down };
    });
  }, []);
  const type = useCallback((text: string) => {
    if (!link.current) return;
    setState((s) => {
      const xs = [...s.exchanges];
      const live = xs.at(-1);
      if (live) xs[xs.length - 1] = { ...live, said: live.said ? `${live.said} ${text}` : text };
      return { ...s, exchanges: xs };
    });
    link.current.type(text);
  }, []);

  // Leaving the page ends the call.
  useEffect(() => () => link.current?.stop(), []);

  // The screen stays on during a call, where the browser allows it.
  useEffect(() => {
    if (state.phase !== "live" || !("wakeLock" in navigator)) return;
    let lock: { release: () => Promise<void> } | null = null;
    void navigator.wakeLock.request("screen").then(
      (l) => (lock = l),
      () => undefined,
    );
    return () => void lock?.release();
  }, [state.phase]);

  return {
    state,
    start,
    end,
    dismiss,
    mute,
    toggleHold,
    press,
    type,
    levels: () => link.current?.levels() ?? { you: 0, them: 0 },
  };
}

export type VoiceCall = ReturnType<typeof useVoiceCall>;
