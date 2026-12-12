/**
 * Stage 66: the browser's side of a voice call, one link per protocol. Each turns its provider's
 * messages into the same few events, so the page does not care who it is talking to:
 *
 * - Google (Gemini Live): a WebSocket with JSON messages and raw PCM, 16 kHz in, 24 kHz out.
 * - OpenAI (Realtime): WebRTC; the sound is the browser's, the events come on a data channel.
 * - xAI (Grok Voice): a WebSocket in OpenAI's protocol, with raw PCM at 24 kHz both ways.
 */
import { LOOK_UP_TOOL, type VoiceSession } from "@frontier/schema";
import { fromBase64, MicPcm, openMic, PcmPlayer, streamLevel } from "./audio.ts";

export type LinkEvent =
  | { type: "ready" }
  /** What the person said, as heard so far (`final` once the provider is done with it). */
  | { type: "heard"; text: string; final: boolean }
  /** More of what the character is saying. */
  | { type: "said"; text: string }
  /** Who is speaking now, as far as the call can tell. */
  | { type: "speaking"; who: "you" | "them" | null }
  /** The person spoke over the character, who stopped. */
  | { type: "interrupted" }
  /** The character finished a reply. */
  | { type: "replied" }
  /** The character wants to remember something; answer with `answer`. */
  | { type: "look-up"; id: string; name: string; topic: string }
  | { type: "error"; message: string }
  | { type: "closed" };

export interface VoiceLink {
  start(): Promise<void>;
  /** Something typed during the call: the character hears it and answers aloud. */
  type(text: string): void;
  /** Off while muted, or while Hold to talk is not held. */
  listen(on: boolean): void;
  answer(id: string, name: string, text: string): void;
  /** How loud the person and the character are now, 0 to 1. */
  levels(): { you: number; them: number };
  stop(): void;
}

export interface LinkOptions {
  session: VoiceSession;
  on: (e: LinkEvent) => void;
  /** For a voice's sample: no microphone, say `line` and stop. */
  sample?: { line: string; onAudio?: (pcm: Int16Array[], rate: number) => void };
}

/** Lets the browser tests stand in for the provider. */
declare global {
  interface Window {
    __frontierVoiceLink?: (o: LinkOptions) => VoiceLink;
  }
}

export function makeLink(o: LinkOptions): VoiceLink {
  if (typeof window !== "undefined" && window.__frontierVoiceLink)
    return window.__frontierVoiceLink(o);
  if (o.session.provider === "google") return new GeminiLink(o);
  if (o.session.provider === "openai") return new OpenAiLink(o);
  return new RealtimeSocketLink(o);
}

const sampleText = (line: string) =>
  `Say this line aloud, exactly as written, in your own voice, and nothing else: "${line}"`;

// ---- Google -------------------------------------------------------------------------------------

/** What a Gemini Live message means, as events; `audio` holds the sound to play. */
export function geminiEvents(msg: Record<string, unknown>): {
  events: LinkEvent[];
  audio: string[];
  resume?: string;
  goAway?: boolean;
} {
  const events: LinkEvent[] = [];
  const audio: string[] = [];
  if (msg.setupComplete) events.push({ type: "ready" });
  const content = msg.serverContent as
    | {
        modelTurn?: { parts?: { inlineData?: { data?: string } }[] };
        inputTranscription?: { text?: string; finished?: boolean };
        outputTranscription?: { text?: string };
        interrupted?: boolean;
        turnComplete?: boolean;
      }
    | undefined;
  if (content) {
    for (const part of content.modelTurn?.parts ?? []) {
      if (part.inlineData?.data) audio.push(part.inlineData.data);
    }
    if (content.inputTranscription?.text) {
      // Google sends the person's words in pieces, the last one marked finished: all are pieces.
      events.push({ type: "heard", text: content.inputTranscription.text, final: false });
    }
    if (content.outputTranscription?.text) {
      events.push({ type: "said", text: content.outputTranscription.text });
    }
    if (content.interrupted) events.push({ type: "interrupted" });
    if (content.turnComplete) events.push({ type: "replied" });
  }
  const tool = msg.toolCall as
    { functionCalls?: { id?: string; name?: string; args?: { topic?: unknown } }[] } | undefined;
  for (const call of tool?.functionCalls ?? []) {
    events.push({
      type: "look-up",
      id: call.id ?? "",
      name: call.name ?? LOOK_UP_TOOL.name,
      topic: typeof call.args?.topic === "string" ? call.args.topic : "",
    });
  }
  const update = msg.sessionResumptionUpdate as
    { newHandle?: string; resumable?: boolean } | undefined;
  return {
    events,
    audio,
    ...(update?.resumable && update.newHandle ? { resume: update.newHandle } : {}),
    ...(msg.goAway ? { goAway: true } : {}),
  };
}

class GeminiLink implements VoiceLink {
  private ws: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private mic: MicPcm | null = null;
  private player: PcmPlayer | null = null;
  private handle: string | null = null;
  private stopped = false;
  private you = 0;
  /** Set while the character's reply is still being heard. */
  private replying = false;

  constructor(private readonly o: LinkOptions) {}

  private setup() {
    const s = this.o.session;
    return {
      setup: {
        model: `models/${s.providerModel}`,
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: s.voice.id } } },
        },
        systemInstruction: { parts: [{ text: s.instructions }] },
        ...(this.o.sample ? {} : { tools: [{ functionDeclarations: [LOOK_UP_TOOL] }] }),
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: { slidingWindow: {} },
        sessionResumption: this.handle ? { handle: this.handle } : {},
      },
    };
  }

  async start(): Promise<void> {
    this.ctx = new AudioContext();
    this.player = new PcmPlayer(this.ctx, 24_000, () => {
      if (!this.replying) this.o.on({ type: "speaking", who: null });
    });
    if (!this.o.sample) {
      this.stream = await openMic();
      this.mic = new MicPcm(this.ctx, this.stream, 16_000, (data, level) => {
        this.you = level;
        if (data && this.ws?.readyState === WebSocket.OPEN) {
          this.ws.send(
            JSON.stringify({
              realtimeInput: { audio: { data, mimeType: "audio/pcm;rate=16000" } },
            }),
          );
        }
      });
      await this.mic.start();
    } else {
      this.player.record = true;
    }
    this.connect();
  }

  private connect() {
    const ws = new WebSocket(
      `${this.o.session.url}?access_token=${encodeURIComponent(this.o.session.token)}`,
    );
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify(this.setup()));
    ws.onmessage = async (e: MessageEvent<string | Blob>) => {
      const text = typeof e.data === "string" ? e.data : await e.data.text();
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }
      const { events, audio, resume, goAway } = geminiEvents(msg);
      if (resume) this.handle = resume;
      for (const a of audio) {
        if (!this.replying) {
          this.replying = true;
          this.o.on({ type: "speaking", who: "them" });
        }
        this.player?.play(fromBase64(a));
      }
      for (const ev of events) {
        if (ev.type === "interrupted") {
          this.player?.flush();
          this.replying = false;
        }
        if (ev.type === "replied") this.replying = false;
        if (ev.type === "ready" && this.o.sample) {
          ws.send(
            JSON.stringify({
              clientContent: {
                turns: [{ role: "user", parts: [{ text: sampleText(this.o.sample.line) }] }],
                turnComplete: true,
              },
            }),
          );
        }
        if (ev.type === "replied" && this.o.sample) {
          const wait = () =>
            this.player?.busy
              ? setTimeout(wait, 100)
              : (this.o.sample?.onAudio?.(this.player?.recorded ?? [], 24_000), this.stop());
          wait();
        }
        this.o.on(ev);
      }
      // The connection is closing soon (about every ten minutes): go on in a new one.
      if (goAway && this.handle) {
        ws.onclose = null;
        ws.close();
        this.connect();
      }
    };
    ws.onclose = (e) => {
      if (this.stopped) return;
      if (e.code !== 1000 && e.reason) this.o.on({ type: "error", message: e.reason });
      this.o.on({ type: "closed" });
    };
    ws.onerror = () => {
      if (!this.stopped) this.o.on({ type: "error", message: "The call could not reach Google." });
    };
  }

  type(text: string) {
    this.ws?.send(JSON.stringify({ realtimeInput: { text } }));
  }

  listen(on: boolean) {
    if (this.mic) this.mic.open = on;
  }

  answer(id: string, name: string, text: string) {
    this.ws?.send(
      JSON.stringify({
        toolResponse: { functionResponses: [{ id, name, response: { result: text } }] },
      }),
    );
  }

  levels() {
    return { you: this.mic?.open ? this.you : 0, them: this.player?.level() ?? 0 };
  }

  stop() {
    this.stopped = true;
    this.ws?.close(1000);
    this.mic?.stop();
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    void this.ctx?.close();
  }
}

// ---- OpenAI's protocol (OpenAI over WebRTC, xAI over a WebSocket) ---------------------------------

/** What a Realtime message means, as events; `audio` holds sound to play (WebSocket only). */
export function realtimeEvents(msg: Record<string, unknown>): {
  events: LinkEvent[];
  audio: string[];
  /** The id of the person's words heard so far, for providers that send all of it each time. */
} {
  const events: LinkEvent[] = [];
  const audio: string[] = [];
  const type = String(msg.type ?? "");
  const delta = typeof msg.delta === "string" ? msg.delta : "";
  switch (type) {
    case "session.created":
    case "session.updated":
      events.push({ type: "ready" });
      break;
    case "input_audio_buffer.speech_started":
      events.push({ type: "speaking", who: "you" });
      break;
    case "input_audio_buffer.speech_stopped":
      events.push({ type: "speaking", who: null });
      break;
    case "conversation.item.input_audio_transcription.delta":
      if (delta) events.push({ type: "heard", text: delta, final: false });
      break;
    case "conversation.item.input_audio_transcription.updated":
      // xAI sends what was heard so far, whole, each time.
      if (typeof msg.transcript === "string") {
        events.push({ type: "heard", text: msg.transcript, final: false });
      }
      break;
    case "conversation.item.input_audio_transcription.completed":
      events.push({
        type: "heard",
        text: typeof msg.transcript === "string" ? msg.transcript : "",
        final: true,
      });
      break;
    case "response.output_audio_transcript.delta":
    case "response.audio_transcript.delta":
      if (delta) events.push({ type: "said", text: delta });
      break;
    case "response.output_audio.delta":
    case "response.audio.delta":
      if (delta) audio.push(delta);
      break;
    case "output_audio_buffer.started":
      events.push({ type: "speaking", who: "them" });
      break;
    case "output_audio_buffer.stopped":
      events.push({ type: "speaking", who: null });
      break;
    case "output_audio_buffer.cleared":
      events.push({ type: "interrupted" });
      break;
    case "response.function_call_arguments.done": {
      let topic = "";
      try {
        const args = JSON.parse(String(msg.arguments ?? "{}")) as { topic?: unknown };
        if (typeof args.topic === "string") topic = args.topic;
      } catch {
        /* no arguments */
      }
      events.push({
        type: "look-up",
        id: String(msg.call_id ?? ""),
        name: String(msg.name ?? LOOK_UP_TOOL.name),
        topic,
      });
      break;
    }
    case "response.done": {
      const output = (msg.response as { output?: { type?: string }[] } | undefined)?.output ?? [];
      // A reply that only asked to look something up is not finished: the answer follows.
      if (!output.some((x) => x.type === "function_call")) events.push({ type: "replied" });
      break;
    }
    case "error": {
      const e = msg.error as { message?: string } | undefined;
      events.push({ type: "error", message: e?.message ?? "The call hit an error." });
      break;
    }
  }
  return { events, audio };
}

const textItem = (text: string) => ({
  type: "conversation.item.create",
  item: { type: "message", role: "user", content: [{ type: "input_text", text }] },
});
const toolOutput = (id: string, text: string) => ({
  type: "conversation.item.create",
  item: { type: "function_call_output", call_id: id, output: JSON.stringify({ result: text }) },
});

class OpenAiLink implements VoiceLink {
  private pc: RTCPeerConnection | null = null;
  private channel: RTCDataChannel | null = null;
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private audio: HTMLAudioElement | null = null;
  private them: () => number = () => 0;
  private you: () => number = () => 0;
  private stopped = false;

  constructor(private readonly o: LinkOptions) {}

  private send(msg: unknown) {
    if (this.channel?.readyState === "open") this.channel.send(JSON.stringify(msg));
  }

  async start(): Promise<void> {
    this.ctx = new AudioContext();
    const pc = new RTCPeerConnection();
    this.pc = pc;
    this.audio = new Audio();
    this.audio.autoplay = true;
    pc.ontrack = (e) => {
      const remote = e.streams[0];
      if (!remote || !this.audio || !this.ctx) return;
      this.audio.srcObject = remote;
      this.them = streamLevel(this.ctx, remote);
    };
    if (this.o.sample) {
      pc.addTransceiver("audio", { direction: "recvonly" });
    } else {
      this.stream = await openMic();
      for (const track of this.stream.getAudioTracks()) pc.addTrack(track, this.stream);
      this.you = streamLevel(this.ctx, this.stream);
    }
    const channel = pc.createDataChannel("oai-events");
    this.channel = channel;
    channel.onmessage = (e: MessageEvent<string>) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(e.data) as Record<string, unknown>;
      } catch {
        return;
      }
      for (const ev of realtimeEvents(msg).events) {
        if (ev.type === "ready" && this.o.sample && msg.type === "session.created") {
          this.send(textItem(sampleText(this.o.sample.line)));
          this.send({ type: "response.create" });
        }
        if (ev.type === "speaking" && ev.who === null && this.o.sample) {
          setTimeout(() => this.stop(), 300);
        }
        this.o.on(ev);
      }
    };
    pc.onconnectionstatechange = () => {
      if (this.stopped) return;
      if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
        this.o.on({ type: "closed" });
      }
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const res = await fetch(this.o.session.url, {
      method: "POST",
      body: offer.sdp ?? "",
      headers: {
        authorization: `Bearer ${this.o.session.token}`,
        "content-type": "application/sdp",
      },
    });
    if (!res.ok) throw new Error("OpenAI did not take the call. Try again.");
    await pc.setRemoteDescription({ type: "answer", sdp: await res.text() });
  }

  type(text: string) {
    this.send(textItem(text));
    this.send({ type: "response.create" });
  }

  listen(on: boolean) {
    for (const t of this.stream?.getAudioTracks() ?? []) t.enabled = on;
  }

  answer(id: string, _name: string, text: string) {
    this.send(toolOutput(id, text));
    this.send({ type: "response.create" });
  }

  levels() {
    return { you: this.you(), them: this.them() };
  }

  stop() {
    this.stopped = true;
    this.channel?.close();
    this.pc?.close();
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    if (this.audio) this.audio.srcObject = null;
    void this.ctx?.close();
  }
}

/** xAI: OpenAI's protocol over a WebSocket, with raw PCM at 24 kHz both ways. */
class RealtimeSocketLink implements VoiceLink {
  private ws: WebSocket | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private mic: MicPcm | null = null;
  private player: PcmPlayer | null = null;
  private you = 0;
  private stopped = false;
  private configured = false;

  constructor(private readonly o: LinkOptions) {}

  private send(msg: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  async start(): Promise<void> {
    const s = this.o.session;
    this.ctx = new AudioContext();
    this.player = new PcmPlayer(this.ctx, 24_000, () => this.o.on({ type: "speaking", who: null }));
    if (this.o.sample) this.player.record = true;
    else {
      this.stream = await openMic();
      this.mic = new MicPcm(this.ctx, this.stream, 24_000, (data, level) => {
        this.you = level;
        if (data) this.send({ type: "input_audio_buffer.append", audio: data });
      });
      await this.mic.start();
    }
    const ws = new WebSocket(s.url, [`xai-client-secret.${s.token}`]);
    this.ws = ws;
    ws.onopen = () =>
      this.send({
        type: "session.update",
        session: {
          instructions: s.instructions,
          voice: s.voice.id,
          turn_detection: this.o.sample ? null : { type: "server_vad" },
          audio: {
            input: { format: { type: "audio/pcm", rate: 24_000 } },
            output: { format: { type: "audio/pcm", rate: 24_000 } },
          },
          ...(this.o.sample ? {} : { tools: [{ type: "function", ...LOOK_UP_TOOL }] }),
        },
      });
    ws.onmessage = (e: MessageEvent<string>) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(e.data) as Record<string, unknown>;
      } catch {
        return;
      }
      const { events, audio } = realtimeEvents(msg);
      for (const a of audio) {
        if (!this.player?.busy) this.o.on({ type: "speaking", who: "them" });
        this.player?.play(fromBase64(a));
      }
      for (const ev of events) {
        if (ev.type === "speaking" && ev.who === "you") this.player?.flush();
        if (ev.type === "ready" && !this.configured && msg.type === "session.updated") {
          this.configured = true;
          if (this.o.sample) {
            this.send(textItem(sampleText(this.o.sample.line)));
            this.send({ type: "response.create" });
          }
        }
        if (ev.type === "replied" && this.o.sample) {
          const wait = () =>
            this.player?.busy
              ? setTimeout(wait, 100)
              : (this.o.sample?.onAudio?.(this.player?.recorded ?? [], 24_000), this.stop());
          wait();
        }
        this.o.on(ev);
      }
    };
    ws.onclose = () => {
      if (!this.stopped) this.o.on({ type: "closed" });
    };
    ws.onerror = () => {
      if (!this.stopped) this.o.on({ type: "error", message: "The call could not reach xAI." });
    };
  }

  type(text: string) {
    this.send(textItem(text));
    this.send({ type: "response.create" });
  }

  listen(on: boolean) {
    if (this.mic) this.mic.open = on;
  }

  answer(id: string, _name: string, text: string) {
    this.send(toolOutput(id, text));
    this.send({ type: "response.create" });
  }

  levels() {
    return { you: this.mic?.open ? this.you : 0, them: this.player?.level() ?? 0 };
  }

  stop() {
    this.stopped = true;
    this.ws?.close(1000);
    this.mic?.stop();
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    void this.ctx?.close();
  }
}
