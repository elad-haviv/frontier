/* global AudioWorkletProcessor, sampleRate, registerProcessor */
/**
 * Stage 66: the microphone's sound for a voice call, as 16-bit PCM at the rate the provider wants
 * (`processorOptions.rate`), posted every ~40 ms with how loud it was. Runs in the audio thread.
 */
class VoiceMic extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.rate = options.processorOptions.rate;
    this.step = sampleRate / this.rate;
    this.pos = 0;
    this.out = new Int16Array(Math.round(this.rate * 0.04));
    this.n = 0;
    this.peak = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    // Simple resampling: take the input at the output's pace, averaging what lies between.
    while (this.pos < channel.length) {
      const from = Math.floor(this.pos);
      const to = Math.min(channel.length, Math.floor(this.pos + this.step));
      let sum = 0;
      for (let i = from; i < Math.max(to, from + 1); i++) sum += channel[i];
      const v = Math.max(-1, Math.min(1, sum / Math.max(1, to - from)));
      this.peak = Math.max(this.peak, Math.abs(v));
      this.out[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.n === this.out.length) {
        this.port.postMessage({ pcm: this.out.buffer, level: this.peak }, [this.out.buffer]);
        this.out = new Int16Array(this.out.length);
        this.n = 0;
        this.peak = 0;
      }
      this.pos += this.step;
    }
    this.pos -= channel.length;
    return true;
  }
}

registerProcessor("voice-mic", VoiceMic);
