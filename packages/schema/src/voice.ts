/**
 * Talking out loud with a character (stage 66). Live voice needs a model that hears and speaks in
 * one stream, which OpenRouter does not offer, so it goes to Google (Gemini Live), OpenAI
 * (Realtime) or xAI (Grok Voice) with the person's own key for that provider. The server turns the
 * key into a short-lived token for one call and the browser talks to the provider directly; the
 * audio never passes through Frontier.
 */
import { z } from "zod";

export const VoiceProvider = z.enum(["google", "openai", "xai"]);
export type VoiceProvider = z.infer<typeof VoiceProvider>;

export interface VoiceModelInfo {
  /** Provider-qualified, as stored in settings: "google:gemini-4-live". */
  id: string;
  provider: VoiceProvider;
  /** The provider's own name for it. */
  model: string;
  name: string;
  /** A rough cost of a minute of talk, both ways, in US dollars, from the published prices. */
  usdPerMinute: number;
  note: string;
}

/**
 * The live voice models Frontier knows, best first within each provider. Providers' model lists do
 * not say which models are live voice ones, so this list is kept here (checked 2026-12-12).
 */
export const VOICE_MODELS: VoiceModelInfo[] = [
  {
    id: "google:gemini-4-live",
    provider: "google",
    model: "gemini-4-live",
    name: "Gemini 4 Live",
    usdPerMinute: 0.023,
    note: "Google's newest live voice model (preview).",
  },
  {
    id: "google:gemini-3.8-live",
    provider: "google",
    model: "gemini-3.8-live",
    name: "Gemini 3.8 Live",
    usdPerMinute: 0.023,
    note: "Google's steady live voice model.",
  },
  {
    id: "openai:gpt-realtime-2.1",
    provider: "openai",
    model: "gpt-realtime-2.1",
    name: "GPT Realtime 2.1",
    usdPerMinute: 0.09,
    note: "The best at acting a voice.",
  },
  {
    id: "openai:gpt-realtime-2.1-mini",
    provider: "openai",
    model: "gpt-realtime-2.1-mini",
    name: "GPT Realtime 2.1 mini",
    usdPerMinute: 0.03,
    note: "Cheaper, a little plainer.",
  },
  {
    id: "xai:grok-voice-3.0",
    provider: "xai",
    model: "grok-voice-3.0",
    name: "Grok Voice 3",
    usdPerMinute: 0.05,
    note: "xAI's live voice model.",
  },
];

/** The model Frontier suggests first, among the providers this device has a key for. */
export const SUGGESTED_VOICE_MODEL: Record<VoiceProvider, string> = {
  google: "google:gemini-4-live",
  openai: "openai:gpt-realtime-2.1",
  xai: "xai:grok-voice-3.0",
};

export const voiceModel = (id: string | null | undefined): VoiceModelInfo | null =>
  VOICE_MODELS.find((m) => m.id === id) ?? null;

/** A voice the character can speak in. */
export const Voice = z.object({
  id: z.string(),
  name: z.string(),
  /** A few words on how it sounds; empty for a voice Frontier has no note for. */
  note: z.string(),
  /** The person's own voice, made with the provider, rather than one of its built-in ones. */
  custom: z.boolean().default(false),
});
export type Voice = z.infer<typeof Voice>;

const v = (id: string, note: string, name = id[0]!.toUpperCase() + id.slice(1)): Voice => ({
  id,
  name,
  note,
  custom: false,
});

/**
 * The built-in voices and Frontier's note on each. Google and xAI also list voices by API (with the
 * person's custom ones); OpenAI has no such list, so this one is used as it stands.
 */
export const BUILT_IN_VOICES: Record<VoiceProvider, Voice[]> = {
  google: [
    v("Charon", "low, informative"),
    v("Orus", "firm, older"),
    v("Kore", "firm, clear"),
    v("Puck", "light, upbeat"),
    v("Fenrir", "rough, excitable"),
    v("Aoede", "breezy"),
    v("Leda", "young"),
    v("Zephyr", "bright"),
    v("Gacrux", "mature"),
    v("Algenib", "gravelly"),
    v("Enceladus", "breathy"),
    v("Iapetus", "clear"),
    v("Achernar", "soft"),
    v("Vindemiatrix", "gentle"),
    v("Sulafat", "warm"),
    v("Schedar", "even"),
    v("Alnilam", "firm"),
    v("Algieba", "smooth"),
    v("Despina", "smooth"),
    v("Umbriel", "easy-going"),
    v("Callirrhoe", "easy-going"),
    v("Autonoe", "bright"),
    v("Erinome", "clear"),
    v("Rasalgethi", "informative"),
    v("Laomedeia", "upbeat"),
    v("Pulcherrima", "forward"),
    v("Achird", "friendly"),
    v("Zubenelgenubi", "casual"),
    v("Sadachbia", "lively"),
    v("Sadaltager", "knowing"),
  ],
  openai: [
    v("marin", "warm, natural"),
    v("cedar", "low, natural"),
    v("ash", "clear, direct"),
    v("ballad", "soft, storytelling"),
    v("coral", "bright, friendly"),
    v("echo", "even, calm"),
    v("sage", "gentle, thoughtful"),
    v("shimmer", "light, airy"),
    v("verse", "expressive"),
    v("alloy", "neutral"),
  ],
  xai: [
    v("eve", "warm, lively"),
    v("ara", "soft, friendly"),
    v("rex", "firm, confident"),
    v("sal", "smooth, even"),
    v("leo", "deep, steady"),
  ],
};

/** `GET /api/characters/voices?provider=` */
export interface VoicesResponse {
  provider: VoiceProvider;
  voices: Voice[];
  /** Where the list came from: the provider's own list, or Frontier's when there is none. */
  from: "provider" | "frontier";
}

/** The one thing the character can do mid-call: look up what the entries say about something. */
export const LOOK_UP_TOOL = {
  name: "look_up",
  description:
    "Remember what you know about someone, somewhere or something that came up and is not in what you were given. Use it before answering about it.",
  parameters: {
    type: "object",
    properties: { topic: { type: "string", description: "A name or a few words." } },
    required: ["topic"],
  },
} as const;

/** `POST /api/characters/voice/session` */
export const VoiceSessionRequest = z.object({
  path: z.string().min(1),
});

/** What the browser needs to open the call with the provider. */
export interface VoiceSession {
  provider: VoiceProvider;
  /** Provider-qualified. */
  model: string;
  /** The provider's own model name. */
  providerModel: string;
  /** The one-use token; good for starting a call for about a minute. */
  token: string;
  expiresAt: string;
  voice: Voice;
  /** What the character is told: their profile, the moment, the entries, and how to speak. */
  instructions: string;
  /** Where the browser connects (a WebSocket for Google and xAI, the WebRTC call address for OpenAI). */
  url: string;
  usdPerMinute: number;
  /** For the log of the call. */
  call: string;
}

/** `POST /api/characters/voice/look-up` */
export const VoiceLookUpRequest = z.object({
  path: z.string().min(1),
  topic: z.string().trim().min(1).max(300),
});

/** `POST /api/characters/voice/turn`: one exchange of a call, saved into the conversation. */
export const VoiceTurnRequest = z.object({
  path: z.string().min(1),
  talk: z
    .string()
    .regex(/^[a-z0-9]{12}$/)
    .nullish(),
  /** What the person said (heard, or typed during the call); empty when the character spoke first. */
  said: z.string().max(4000),
  /** What the character said back. */
  answer: z.string().max(8000),
  /** The person spoke over the character, who stopped. */
  cut: z.boolean().default(false),
  at: z.string().datetime().optional(),
});

/** `POST /api/characters/voice/end`: how long the call lasted, for the cost log. */
export const VoiceEndRequest = z.object({
  path: z.string().min(1),
  call: z.string().regex(/^[a-f0-9]{16}$/),
  model: z.string().min(1),
  seconds: z
    .number()
    .min(0)
    .max(24 * 3600),
});

/** `PUT /api/characters/voice`: the character's voice with one provider (writers). */
export const VoiceChoiceRequest = z.object({
  path: z.string().min(1),
  provider: VoiceProvider,
  voice: z.string().min(1).max(200),
});
