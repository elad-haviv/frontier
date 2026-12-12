/**
 * Stage 66: talking out loud with a character. The browser talks to a live voice model (Gemini
 * Live, OpenAI Realtime or Grok Voice) itself; this is the server's side of it:
 *
 * - `session` turns the person's key, carried by the request as always, into a short-lived token
 *   for one call, and gives the character's instructions with it. The key is never sent back.
 * - `voices` lists the voices a provider offers: its own list where it has one (Google, xAI),
 *   with Frontier's note on each voice it knows; OpenAI has none, so Frontier's list is used.
 *
 * Every failure's words are scrubbed of the key, as for the other AI calls.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  BUILT_IN_VOICES,
  LOOK_UP_TOOL,
  SUGGESTED_VOICE_MODEL,
  VOICE_MODELS,
  type Voice,
  type VoiceModelInfo,
  VoiceProvider,
  type VoiceSession,
  type VoicesResponse,
  splitModelId,
  voiceModel,
} from "@frontier/schema";
import { ApiError } from "../errors.js";
import type { SettingsStore } from "../state/settings.js";
import type { CharacterTalk, Profile } from "./characters.js";
import type { Connections, ResolvedProvider } from "./connections.js";

/** How long a token may be used to start a call; the call itself goes on after. */
const START_WITHIN_SECONDS = 120;
/** How long a provider's voice list is kept before it is asked again. */
const VOICE_LIST_MS = 24 * 60 * 60 * 1000;

export interface VoiceDeps {
  connections: Connections;
  settings: SettingsStore;
  characters: CharacterTalk;
  now?: () => Date;
}

/** The provider's words about a failure, without the key, in a sentence for the person. */
function failed(provider: ResolvedProvider, status: number, said: string | null): ApiError {
  if (status === 401 || status === 403) {
    return new ApiError(
      "ai_key_rejected",
      `${provider.name} did not accept the key on this device. Add a working key under AI keys.`,
      { provider: provider.kind, href: "/settings/device/ai-keys" },
    );
  }
  const words = (said ?? `It answered with status ${status}.`).split(provider.key).join("…");
  return new ApiError("ai_failed", `${provider.name} could not start the call. ${words}`);
}

async function bodyOf(res: Response): Promise<Record<string, unknown>> {
  try {
    const b: unknown = await res.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const saidIn = (b: Record<string, unknown>): string | null => {
  const e = b.error;
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") {
    return (e as { message: string }).message;
  }
  return typeof b.message === "string" ? b.message : null;
};

const origin = (baseUrl: string) => new URL(baseUrl).origin;
const wss = (url: string) => url.replace(/^http/, "ws");

/** The voice a character speaks in with a provider: theirs, or a suggestion from their profile. */
export function voiceFor(profile: Profile, provider: VoiceProvider, voices: Voice[]): Voice {
  const chosen = profile.voices?.[provider];
  const found = chosen ? voices.find((v) => v.id === chosen) : undefined;
  if (found) return found;
  if (chosen) return { id: chosen, name: chosen, note: "", custom: false };
  return suggestVoice(profile, provider, voices);
}

/**
 * A first voice from how the profile says the character speaks: a few words of the "voice" traits
 * matched against the notes. Frontier's notes are short, so this is only a start; the author
 * changes it on the profile.
 */
export function suggestVoice(profile: Profile, provider: VoiceProvider, voices: Voice[]): Voice {
  const list = voices.length > 0 ? voices : BUILT_IN_VOICES[provider];
  const speech = profile.traits
    .filter((t) => t.kind === "voice")
    .map((t) => t.text.toLowerCase())
    .join(" ");
  const cues: [RegExp, string[]][] = [
    [/\b(old|elder|aged|weary|tired|grey|gray)\b/, ["older", "mature", "low", "gravelly"]],
    [/\b(young|child|boy|girl|youth)\b/, ["young", "light", "bright", "lively"]],
    [/\b(rough|harsh|gruff|growl)/, ["rough", "gravelly", "firm"]],
    [/\b(soft|quiet|gentle|whisper|hush)/, ["soft", "gentle", "breathy", "airy"]],
    [/\b(warm|kind|friendly)/, ["warm", "friendly"]],
    [/\b(cold|curt|terse|few words|clipped|blunt)/, ["firm", "direct", "even", "low"]],
    [/\b(cheer|merry|laugh|playful|quick)/, ["upbeat", "lively", "light", "excitable"]],
    [/\b(formal|learned|scholar|wise|precise)/, ["knowing", "informative", "clear", "thoughtful"]],
  ];
  let best = list.find((v) => !v.custom) ?? list[0]!;
  let score = 0;
  for (const v of list) {
    if (v.custom) continue;
    const said = new Set(v.note.toLowerCase().split(/[^a-z-]+/));
    let s = 0;
    for (const [cue, words] of cues) {
      if (cue.test(speech)) s += words.filter((w) => said.has(w)).length;
    }
    if (s > score) {
      best = v;
      score = s;
    }
  }
  return best;
}

export class CharacterVoice {
  private readonly now: () => Date;
  private readonly lists = new Map<string, { at: number; voices: Voice[] }>();

  constructor(private readonly d: VoiceDeps) {
    this.now = d.now ?? (() => new Date());
  }

  /**
   * The live voice model of this request: the person's choice when this device has its key, else
   * Frontier's suggestion from a provider it has a key for (Google first, as the cheapest).
   */
  async model(): Promise<{ info: VoiceModelInfo; provider: ResolvedProvider }> {
    const chosen = voiceModel((await this.d.settings.current()).ai.voiceModel);
    if (chosen) {
      const provider = this.d.connections.get(chosen.provider);
      if (provider) return { info: chosen, provider };
      const label = { google: "Google", openai: "OpenAI", xai: "xAI" }[chosen.provider];
      throw new ApiError(
        "ai_key_missing",
        `Voice calls use ${chosen.name}, and this device has no ${label} key. Add one under AI keys, or choose another voice model.`,
        { provider: chosen.provider, href: "/settings/device/ai-keys" },
      );
    }
    for (const kind of VoiceProvider.options) {
      const provider = this.d.connections.get(kind);
      if (provider) return { info: voiceModel(SUGGESTED_VOICE_MODEL[kind])!, provider };
    }
    throw new ApiError(
      "ai_key_missing",
      "Talking out loud needs a Google, OpenAI or xAI key on this device. OpenRouter can't do live voice.",
      { provider: "google", href: "/settings/device/ai-keys" },
    );
  }

  /** The voices a provider offers this person, newest list at most a day old. */
  async voices(kind: VoiceProvider): Promise<VoicesResponse> {
    const builtIn = BUILT_IN_VOICES[kind];
    const provider = this.d.connections.get(kind);
    if (!provider || kind === "openai")
      return { provider: kind, voices: builtIn, from: "frontier" };
    const cacheKey = `${kind}:${createHash("sha256").update(provider.key).digest("hex").slice(0, 16)}`;
    const kept = this.lists.get(cacheKey);
    if (kept && this.now().getTime() - kept.at < VOICE_LIST_MS) {
      return { provider: kind, voices: kept.voices, from: "provider" };
    }
    try {
      const listed =
        kind === "google" ? await this.googleVoices(provider) : await this.xaiVoices(provider);
      if (listed.length === 0) return { provider: kind, voices: builtIn, from: "frontier" };
      // Frontier's notes on the voices it knows; its order first, then the rest as listed.
      const notes = new Map(builtIn.map((v) => [v.id.toLowerCase(), v]));
      const voices = listed
        .map((v) => {
          const known = notes.get(v.id.toLowerCase());
          return known && !v.custom ? { ...known, id: v.id } : v;
        })
        .sort((a, b) => {
          const ia = builtIn.findIndex((v) => v.id.toLowerCase() === a.id.toLowerCase());
          const ib = builtIn.findIndex((v) => v.id.toLowerCase() === b.id.toLowerCase());
          if (a.custom !== b.custom) return a.custom ? -1 : 1;
          return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
        });
      this.lists.set(cacheKey, { at: this.now().getTime(), voices });
      return { provider: kind, voices, from: "provider" };
    } catch {
      return { provider: kind, voices: builtIn, from: "frontier" };
    }
  }

  private async googleVoices(p: ResolvedProvider): Promise<Voice[]> {
    const res = await this.d.connections.http(`${p.baseUrl}/voices?pageSize=500`, {
      headers: { "x-goog-api-key": p.key },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(String(res.status));
    const body = await bodyOf(res);
    const list = Array.isArray(body.voices) ? (body.voices as Record<string, unknown>[]) : [];
    return list.flatMap((v) => {
      const id = typeof v.id === "string" ? v.id : null;
      if (!id) return [];
      const name =
        (typeof v.displayName === "string" && v.displayName) ||
        (typeof v.display_name === "string" && v.display_name) ||
        id;
      const custom = typeof v.type === "string" && v.type !== "prebuilt" && v.type !== "PREBUILT";
      const prompted = v.prompted as { description?: unknown } | undefined;
      const note = typeof prompted?.description === "string" ? prompted.description : "";
      return [{ id, name, note, custom }];
    });
  }

  private async xaiVoices(p: ResolvedProvider): Promise<Voice[]> {
    const res = await this.d.connections.http(`${p.baseUrl}/tts/voices`, {
      headers: { authorization: `Bearer ${p.key}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(String(res.status));
    const body = await bodyOf(res);
    const raw = Array.isArray(body.voices)
      ? body.voices
      : Array.isArray(body.data)
        ? body.data
        : [];
    return (raw as Record<string, unknown>[]).flatMap((v) => {
      const id =
        (typeof v.voice_id === "string" && v.voice_id) ||
        (typeof v.id === "string" && v.id) ||
        (typeof v.name === "string" && v.name) ||
        null;
      if (!id) return [];
      const name = typeof v.name === "string" && v.name ? v.name : id;
      const note = typeof v.description === "string" ? v.description : "";
      const custom = v.type === "custom" || v.custom === true;
      return [{ id, name, note, custom }];
    });
  }

  /**
   * A call with a character: the model and voice, the instructions, and a token that can start
   * it once, for a short while. Refused when the character has no profile, or no key can do it.
   */
  async session(path: string): Promise<VoiceSession> {
    const { info, provider } = await this.model();
    const brief = await this.d.characters.voiceBrief(path);
    const { voices } = await this.voices(info.provider);
    const voice = voiceFor(brief.profile, info.provider, voices);
    const minted =
      info.provider === "google"
        ? await this.googleToken(provider)
        : info.provider === "openai"
          ? await this.openaiToken(provider, info, brief.instructions, voice)
          : await this.xaiToken(provider);
    const { model: providerModel } = splitModelId(info.id);
    const url =
      info.provider === "google"
        ? `${wss(origin(provider.baseUrl))}/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained`
        : info.provider === "openai"
          ? `${provider.baseUrl}/realtime/calls`
          : `${wss(provider.baseUrl)}/realtime?model=${encodeURIComponent(providerModel)}`;
    return {
      provider: info.provider,
      model: info.id,
      providerModel,
      token: minted.token,
      expiresAt: minted.expiresAt,
      voice,
      instructions: brief.instructions,
      url,
      usdPerMinute: info.usdPerMinute,
      call: randomBytes(8).toString("hex"),
    };
  }

  private expiry(seconds: number): string {
    return new Date(this.now().getTime() + seconds * 1000).toISOString();
  }

  private async post(
    p: ResolvedProvider,
    url: string,
    headers: Record<string, string>,
    body: unknown,
  ): Promise<Record<string, unknown>> {
    let res: Response;
    try {
      res = await this.d.connections.http(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new ApiError("ai_failed", `${p.name} could not be reached to start the call.`);
    }
    const read = await bodyOf(res);
    if (!res.ok) throw failed(p, res.status, saidIn(read));
    return read;
  }

  /** Google: a one-use token for the Live API; the browser sends the call's setup itself. */
  private async googleToken(p: ResolvedProvider): Promise<{ token: string; expiresAt: string }> {
    const expiresAt = this.expiry(START_WITHIN_SECONDS);
    const read = await this.post(
      p,
      `${p.baseUrl}/auth_tokens`,
      { "x-goog-api-key": p.key },
      {
        uses: 1,
        // How long the call may go on; it reconnects with the same token within it.
        expireTime: this.expiry(60 * 60),
        newSessionExpireTime: expiresAt,
      },
    );
    const token = typeof read.name === "string" ? read.name : null;
    if (!token) throw new ApiError("ai_failed", "Google did not give a token for the call.");
    return { token, expiresAt };
  }

  /** OpenAI: a client secret that carries the whole call's setup, so the browser only connects. */
  private async openaiToken(
    p: ResolvedProvider,
    info: VoiceModelInfo,
    instructions: string,
    voice: Voice,
  ): Promise<{ token: string; expiresAt: string }> {
    const read = await this.post(
      p,
      `${p.baseUrl}/realtime/client_secrets`,
      { authorization: `Bearer ${p.key}` },
      {
        expires_after: { anchor: "created_at", seconds: START_WITHIN_SECONDS },
        session: {
          type: "realtime",
          model: info.model,
          instructions,
          audio: {
            input: {
              transcription: { model: "gpt-4o-mini-transcribe" },
              turn_detection: { type: "semantic_vad", interrupt_response: true },
            },
            output: { voice: voice.id },
          },
          tools: [{ type: "function", ...LOOK_UP_TOOL }],
          tool_choice: "auto",
        },
      },
    );
    const token =
      typeof read.value === "string"
        ? read.value
        : typeof (read.client_secret as { value?: unknown } | undefined)?.value === "string"
          ? (read.client_secret as { value: string }).value
          : null;
    if (!token) throw new ApiError("ai_failed", "OpenAI did not give a token for the call.");
    const at = typeof read.expires_at === "number" ? read.expires_at * 1000 : null;
    return {
      token,
      expiresAt: at ? new Date(at).toISOString() : this.expiry(START_WITHIN_SECONDS),
    };
  }

  /** xAI: a client secret; the browser sends the call's setup once connected. */
  private async xaiToken(p: ResolvedProvider): Promise<{ token: string; expiresAt: string }> {
    const read = await this.post(
      p,
      `${p.baseUrl}/realtime/client_secrets`,
      { authorization: `Bearer ${p.key}` },
      { expires_after: { seconds: START_WITHIN_SECONDS } },
    );
    const token =
      typeof read.value === "string"
        ? read.value
        : typeof (read.client_secret as { value?: unknown } | undefined)?.value === "string"
          ? (read.client_secret as { value: string }).value
          : null;
    if (!token) throw new ApiError("ai_failed", "xAI did not give a token for the call.");
    const at = typeof read.expires_at === "number" ? read.expires_at * 1000 : null;
    return {
      token,
      expiresAt: at ? new Date(at).toISOString() : this.expiry(START_WITHIN_SECONDS),
    };
  }

  /** The models a person can pick for voice: all of them, with whether this device can use each. */
  static models(): VoiceModelInfo[] {
    return VOICE_MODELS;
  }
}
