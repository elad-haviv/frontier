import { describe, expect, it } from "vitest";
import { geminiEvents, realtimeEvents } from "./links.ts";
import { joinHeard } from "./useVoiceCall.ts";
import { callClock, roughCost } from "./VoiceBar.tsx";

describe("Gemini Live messages", () => {
  it("reads sound, both transcripts, a cut-off and the end of a reply", () => {
    const r = geminiEvents({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: "AAAA" } }] },
        inputTranscription: { text: "Hello" },
        outputTranscription: { text: "I hear you." },
        interrupted: true,
        turnComplete: true,
      },
    });
    expect(r.audio).toEqual(["AAAA"]);
    expect(r.events).toEqual([
      { type: "heard", text: "Hello", final: false },
      { type: "said", text: "I hear you." },
      { type: "interrupted" },
      { type: "replied" },
    ]);
  });

  it("reads a look-up, readiness, and where to resume", () => {
    expect(geminiEvents({ setupComplete: {} }).events).toEqual([{ type: "ready" }]);
    const r = geminiEvents({
      toolCall: { functionCalls: [{ id: "c1", name: "look_up", args: { topic: "Vaakh" } }] },
      sessionResumptionUpdate: { newHandle: "h2", resumable: true },
      goAway: { timeLeft: "5s" },
    });
    expect(r.events).toEqual([{ type: "look-up", id: "c1", name: "look_up", topic: "Vaakh" }]);
    expect(r.resume).toBe("h2");
    expect(r.goAway).toBe(true);
  });
});

describe("Realtime messages (OpenAI and xAI)", () => {
  const ev = (msg: Record<string, unknown>) => realtimeEvents(msg).events;
  it("reads who speaks and what is said, in either event name", () => {
    expect(ev({ type: "input_audio_buffer.speech_started" })).toEqual([
      { type: "speaking", who: "you" },
    ]);
    expect(ev({ type: "response.output_audio_transcript.delta", delta: "We" })).toEqual([
      { type: "said", text: "We" },
    ]);
    expect(ev({ type: "response.audio_transcript.delta", delta: " keep" })).toEqual([
      { type: "said", text: " keep" },
    ]);
    expect(
      ev({ type: "conversation.item.input_audio_transcription.completed", transcript: "Hi there" }),
    ).toEqual([{ type: "heard", text: "Hi there", final: true }]);
    expect(realtimeEvents({ type: "response.output_audio.delta", delta: "UklG" }).audio).toEqual([
      "UklG",
    ]);
  });

  it("does not end a reply that only asked to look something up", () => {
    expect(
      ev({ type: "response.done", response: { output: [{ type: "function_call" }] } }),
    ).toEqual([]);
    expect(ev({ type: "response.done", response: { output: [{ type: "message" }] } })).toEqual([
      { type: "replied" },
    ]);
    expect(
      ev({
        type: "response.function_call_arguments.done",
        call_id: "x",
        name: "look_up",
        arguments: '{"topic":"the ropehouse"}',
      }),
    ).toEqual([{ type: "look-up", id: "x", name: "look_up", topic: "the ropehouse" }]);
  });
});

describe("what was heard", () => {
  it("adds pieces, takes a whole that grew, and takes the final words", () => {
    expect(joinHeard("Hel", "lo", false)).toBe("Hello");
    expect(joinHeard("Hello", "Hello there", false)).toBe("Hello there");
    expect(joinHeard("helo ther", "Hello there.", true)).toBe("Hello there.");
    expect(joinHeard("Hello", "", true)).toBe("Hello");
  });
});

describe("the call's clock and cost", () => {
  it("reads like a clock and a rough price", () => {
    expect(callClock(7)).toBe("0:07");
    expect(callClock(760)).toBe("12:40");
    expect(roughCost(0.023)).toBe("about 2¢");
    expect(roughCost(1.2)).toBe("about $1.20");
  });
});
