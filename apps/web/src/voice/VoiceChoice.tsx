/**
 * Stage 66: the character's voice, on their profile: the voice's name and how it sounds, a ▶ to
 * hear it say a line, and (for writers) Change, which lists the provider's voices to pick from.
 * A sample is a tiny call to the provider; the browser keeps what it heard, so each is made once.
 */
import { Play, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  BUILT_IN_VOICES,
  type Voice,
  type VoiceModelInfo,
  type VoiceProvider,
  voiceFor,
  voiceModelFor,
} from "@frontier/schema";
import { api, type CharacterProfile } from "../api.ts";
import { useDeviceKeys } from "../aiKeys.ts";
import { Link } from "../nav.tsx";
import { wavOf } from "./audio.ts";
import { makeLink, type VoiceLink } from "./links.ts";

const PROVIDER_NAME: Record<VoiceProvider, string> = {
  google: "Google",
  openai: "OpenAI",
  xai: "xAI",
};

// ---- Samples kept in this browser -------------------------------------------------------------

const DB = "frontier-voice-samples";
const heard = new Map<string, Blob>();

function store(): Promise<IDBDatabase | null> {
  return new Promise((done) => {
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => open.result.createObjectStore("samples");
      open.onsuccess = () => done(open.result);
      open.onerror = () => done(null);
    } catch {
      done(null);
    }
  });
}

async function keptSample(key: string): Promise<Blob | null> {
  const mine = heard.get(key);
  if (mine) return mine;
  const db = await store();
  if (!db) return null;
  return new Promise((done) => {
    const get = db.transaction("samples").objectStore("samples").get(key);
    get.onsuccess = () => done(get.result instanceof Blob ? get.result : null);
    get.onerror = () => done(null);
  });
}

async function keepSample(key: string, blob: Blob): Promise<void> {
  heard.set(key, blob);
  const db = await store();
  db?.transaction("samples", "readwrite").objectStore("samples").put(blob, key);
}

/** The ▶ of one voice: plays the kept sample, or asks the provider for one. */
function SampleButton(p: { path: string; name: string; voice: Voice; provider: VoiceProvider }) {
  const [state, setState] = useState<"idle" | "making" | "playing">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const link = useRef<VoiceLink | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  useEffect(
    () => () => {
      link.current?.stop();
      audio.current?.pause();
    },
    [],
  );

  const play = (blob: Blob) => {
    const a = new Audio(URL.createObjectURL(blob));
    audio.current = a;
    setState("playing");
    a.onended = () => setState("idle");
    void a.play().catch(() => setState("idle"));
  };

  async function go() {
    if (state !== "idle") {
      link.current?.stop();
      audio.current?.pause();
      setState("idle");
      return;
    }
    setProblem(null);
    const key = `${p.provider}:${p.voice.id}:${p.path}`;
    const kept = await keptSample(key);
    if (kept) return play(kept);
    setState("making");
    try {
      const session = await api.voiceSession(p.path, { voice: p.voice.id });
      const l = makeLink({
        session,
        on: (e) => {
          if (e.type === "speaking" && e.who === "them") setState("playing");
          if (e.type === "error") setProblem(e.message);
          if (e.type === "closed") setState("idle");
        },
        sample: {
          line: session.line ?? "",
          onAudio: (pcm, rate) => {
            if (pcm.length > 0) void keepSample(key, wavOf(pcm, rate));
            setState("idle");
          },
        },
      });
      link.current = l;
      await l.start();
      // A sample never runs long.
      setTimeout(() => {
        if (link.current === l) {
          l.stop();
          setState("idle");
        }
      }, 20_000);
    } catch (err) {
      setState("idle");
      setProblem(err instanceof Error ? err.message : "The sample could not be made.");
    }
  }

  return (
    <>
      <button
        type="button"
        className={`voice-play${state === "making" ? " is-busy" : ""}`}
        aria-label={state === "idle" ? `Hear ${p.voice.name}` : `Stop ${p.voice.name}`}
        title={state === "making" ? "Making a sample…" : `Hear ${p.name} in ${p.voice.name}`}
        onClick={() => void go()}
      >
        {state === "idle" ? (
          <Play size={12} fill="currentColor" aria-hidden="true" />
        ) : (
          <Square size={10} fill="currentColor" aria-hidden="true" />
        )}
      </button>
      {problem && (
        <span className="sr-only" role="alert">
          {problem}
        </span>
      )}
    </>
  );
}

export function VoiceChoice(p: {
  path: string;
  name: string;
  profile: CharacterProfile;
  canWrite: boolean;
  onChosen: (profile: CharacterProfile) => void;
}) {
  const { keys } = useDeviceKeys();
  const [chosenModel, setChosenModel] = useState<string | null | undefined>(undefined);
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [listing, setListing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api.settings().then(
      (s) => live && setChosenModel(s.ai.voiceModel ?? null),
      () => live && setChosenModel(null),
    );
    return () => {
      live = false;
    };
  }, []);

  const model: VoiceModelInfo | null =
    chosenModel === undefined ? null : voiceModelFor(chosenModel, (kind) => Boolean(keys[kind]));
  const provider = model?.provider ?? null;

  useEffect(() => {
    setVoices(null);
    if (!provider) return;
    let live = true;
    api.voices(provider).then(
      (r) => live && setVoices(r.voices),
      () => live && setVoices(BUILT_IN_VOICES[provider]),
    );
    return () => {
      live = false;
    };
  }, [provider]);

  if (chosenModel === undefined) return null;
  if (!provider || !model) {
    return (
      <section className="talk-voice">
        <h3>Voice</h3>
        <p className="muted talk-none">
          Talking out loud needs a Google, OpenAI or xAI key on this device.{" "}
          <Link to="/settings/device/ai-keys">Add a key</Link>
        </p>
      </section>
    );
  }

  const list = voices ?? BUILT_IN_VOICES[provider];
  const own = p.profile.voices?.[provider];
  const voice = voiceFor(p.profile, provider, list);

  async function choose(v: Voice) {
    setError(null);
    try {
      const r = await api.chooseVoice(p.path, provider!, v.id);
      p.onChosen(r.profile);
      setListing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The voice could not be kept.");
    }
  }

  return (
    <section className="talk-voice">
      <h3>
        Voice <span className="talk-count">{PROVIDER_NAME[provider]}</span>
      </h3>
      <div className="talk-voice-row">
        <SampleButton path={p.path} name={p.name} voice={voice} provider={provider} />
        <span className="talk-voice-name">
          <strong>{voice.name}</strong>
          <span>
            {voice.note ? `${voice.note[0]!.toUpperCase()}${voice.note.slice(1)}. ` : ""}
            {own ? "" : `Suggested from how ${p.name} speaks.`}
          </span>
        </span>
        {p.canWrite && (
          <button
            type="button"
            className="plain"
            aria-expanded={listing}
            onClick={() => setListing(!listing)}
          >
            {listing ? "Done" : "Change"}
          </button>
        )}
      </div>
      {listing && (
        <ul className="talk-voice-list" aria-label={`Voices for ${p.name}`}>
          {list.map((v) => (
            <li key={v.id} className={v.id === voice.id ? "is-chosen" : ""}>
              <SampleButton path={p.path} name={p.name} voice={v} provider={provider} />
              <button
                type="button"
                className="plain"
                aria-pressed={v.id === voice.id}
                onClick={() => void choose(v)}
              >
                {v.name}
                {v.custom ? " (yours)" : ""}
              </button>
              <em>{v.note}</em>
            </li>
          ))}
        </ul>
      )}
      {listing && (
        <p className="muted talk-none">
          ▶ has {p.name} say one line in that voice: a tiny call to {PROVIDER_NAME[provider]}, kept
          on this device after the first time.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
