/**
 * Stage 66: sound in and out of a voice call, for the providers that send raw audio over a
 * WebSocket (Google, xAI). OpenAI's call is WebRTC, where the browser does this itself.
 */

/** Base64 of 16-bit PCM, as the providers send and take it. */
export function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromBase64(data: string): Int16Array {
  const s = atob(data);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
}

/** Why the microphone could not be used, in a sentence for the person. */
export function micProblem(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Frontier can't hear you. Allow the microphone for this site in your browser, then try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No microphone was found. Connect one, then try again.";
  }
  if (name === "NotReadableError") {
    return "The microphone is in use by another app. Close it, then try again.";
  }
  return "The microphone could not be started.";
}

export async function openMic(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw Object.assign(new Error("No microphone"), { name: "NotFoundError" });
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

/** The microphone as PCM chunks at `rate`, with a level from 0 to 1. */
export class MicPcm {
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  /** Off while muted, or while Hold to talk is not held. */
  open = true;

  constructor(
    private readonly ctx: AudioContext,
    private readonly stream: MediaStream,
    private readonly rate: number,
    private readonly onChunk: (base64: string, level: number) => void,
  ) {}

  async start(): Promise<void> {
    await this.ctx.audioWorklet.addModule("/voice-mic.js");
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "voice-mic", {
      processorOptions: { rate: this.rate },
    });
    this.node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
      if (!this.open) {
        this.onChunk("", 0);
        return;
      }
      this.onChunk(toBase64(e.data.pcm), e.data.level);
    };
    this.source.connect(this.node);
  }

  stop(): void {
    this.source?.disconnect();
    this.node?.disconnect();
    this.node = null;
  }
}

/** Plays 16-bit PCM chunks one after another, and can be cut off when the person speaks over it. */
export class PcmPlayer {
  private at = 0;
  private playing = new Set<AudioBufferSourceNode>();
  private readonly analyser: AnalyserNode;
  private readonly levels: Uint8Array<ArrayBuffer>;
  /** Everything played, for keeping a voice's sample. */
  recorded: Int16Array[] = [];
  record = false;

  constructor(
    private readonly ctx: AudioContext,
    private readonly rate: number,
    /** Told when the last chunk has finished playing. */
    private readonly onIdle: () => void = () => undefined,
  ) {
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.levels = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
    this.analyser.connect(ctx.destination);
  }

  play(pcm: Int16Array): void {
    if (pcm.length === 0) return;
    if (this.record) this.recorded.push(pcm.slice());
    const buffer = this.ctx.createBuffer(1, pcm.length, this.rate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) data[i] = pcm[i]! / 0x8000;
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(this.analyser);
    const start = Math.max(this.ctx.currentTime + 0.03, this.at);
    node.start(start);
    this.at = start + buffer.duration;
    this.playing.add(node);
    node.onended = () => {
      this.playing.delete(node);
      if (this.playing.size === 0) this.onIdle();
    };
  }

  /** Whether anything is still to be heard. */
  get busy(): boolean {
    return this.playing.size > 0;
  }

  /** Stops at once: the person spoke over the character. */
  flush(): void {
    for (const node of this.playing) {
      node.onended = null;
      try {
        node.stop();
      } catch {
        /* not started yet */
      }
    }
    this.playing.clear();
    this.at = 0;
  }

  /** How loud it is now, from 0 to 1. */
  level(): number {
    this.analyser.getByteTimeDomainData(this.levels);
    let peak = 0;
    for (const v of this.levels) peak = Math.max(peak, Math.abs(v - 128) / 128);
    return peak;
  }
}

/** How loud a MediaStream is (OpenAI's voice, which arrives as a stream), from 0 to 1. */
export function streamLevel(ctx: AudioContext, stream: MediaStream): () => number {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const levels = new Uint8Array(new ArrayBuffer(analyser.fftSize));
  return () => {
    analyser.getByteTimeDomainData(levels);
    let peak = 0;
    for (const v of levels) peak = Math.max(peak, Math.abs(v - 128) / 128);
    return peak;
  };
}

/** PCM chunks as a WAV file, to keep a voice's sample. */
export function wavOf(chunks: Int16Array[], rate: number): Blob {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, length * 2, true);
  let at = 44;
  for (const c of chunks) {
    for (const v of c) {
      view.setInt16(at, v, true);
      at += 2;
    }
  }
  return new Blob([view.buffer], { type: "audio/wav" });
}
