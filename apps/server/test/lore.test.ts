import { afterEach, describe, expect, it, vi } from "vitest";
import { PublishPlan, serialiseMap, type MapFile, UnpublishedResponse } from "@frontier/schema";
import { lookUp, plainForQuotes } from "../src/ai/lore.js";
import { asAdmin, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t.close());

/** The key this test's "device" holds; it reaches the server only in the keys header. */
const KEY = "sk-or-test-key-1234";
const MODEL = "test/talker";
const NIRANI = "04 Inhabitants/Nirani.md";
const VAAKH = "01 Universe/Vaakh.md";
const WATER = "01 Universe/Water.md";
const OLD = "99 Appendices/Old talk.md";
const LONG = "03 Places/Long Road.md";

const NOTES: Record<string, string> = {
  [NIRANI]:
    "# Nirani\n\nThe Nirani keep time by the pulse of the deep currents, which they call [[Vaakh]].\n" +
    "They have no written calendar.\n",
  [VAAKH]:
    "# Vaakh\n\nVaakh is counted in slow beats felt through the stone floors of the halls.\n",
  [WATER]: "# Water\n\nWater is plentiful in the lowlands.\n",
  "01 Universe/Rain.md": "# Rain\n\nRain brings water to the hills.\n",
  "01 Universe/Rivers.md": "# Rivers\n\nThe rivers carry water and stone.\n",
  "01 Universe/Wells.md": "# Wells\n\nWells give water in the dry months.\n",
  [OLD]: "# Old talk\n\nThe Nirani once had sun clocks.\n",
  [LONG]:
    "# Long Road\n\nA road.\n\n" +
    "## Stones\n\n" +
    "stone ".repeat(1400) +
    "\n\n## Tolls\n\nThe toll on the Long Road is paid in salt.\n",
};

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

interface Call {
  body: { model: string; messages: { role: string; content: string }[]; prompt?: string };
}

/** Stage 70: a check of a character's made-up lines against the lore, which finds nothing here. */
const loreCheck = (body: string): Response | null =>
  body.includes("made up against the entries")
    ? Response.json({
        choices: [{ message: { content: JSON.stringify({ conflicts: [] }) } }],
        usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.001 },
      })
    : null;

/** Stands in for OpenRouter. Each answer is used once, the last one for every later call. */
function provider(answers: object[]) {
  const calls: Call[] = [];
  const fake: typeof fetch = async (input, init) => {
    if (new URL(String(input)).pathname.endsWith("/models")) return Response.json({ data: [] });
    if (String(input).endsWith("/images")) {
      calls.push({ body: JSON.parse(String(init?.body)) });
      return Response.json({
        data: [{ b64_json: PNG.toString("base64") }],
        usage: { cost: 0.04 },
      });
    }
    const checking = loreCheck(String(init?.body));
    if (checking) return checking;
    calls.push({ body: JSON.parse(String(init?.body)) });
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)]!;
    // A whole answer of the provider's own, such as one cut off at the token limit.
    if ("response" in answer) return Response.json(answer.response);
    return Response.json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.004 },
    });
  };
  return { fake, calls };
}

async function start(answers: object[], models: Record<string, string> = { conversation: MODEL }) {
  const p = provider(answers);
  t = await makeTestApp({}, { fetch: p.fake, settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
  t.keys = { openrouter: KEY };
  const res = await t.put("/api/settings/ai", { models });
  expect(res.statusCode, res.body).toBe(200);
  return p;
}

const GROUNDED = {
  paragraphs: [
    {
      text: "The Nirani keep time by the pulse of the deep currents.",
      sources: [NIRANI],
      quotes: [{ path: NIRANI, text: "keep time by the pulse of the deep currents" }],
    },
    {
      text: "They count it in slow beats through stone.",
      sources: [VAAKH, "made/up.md"],
      // Written with the link as plain words and curly quotes: still found.
      quotes: [{ path: VAAKH, text: "counted in slow beats felt through the stone" }],
    },
    {
      text: "Their priests ring bells at dawn.",
      sources: [NIRANI],
      quotes: [{ path: NIRANI, text: "priests ring bells at dawn" }],
    },
  ],
  related: [
    { path: WATER, why: "Also about water." },
    { path: NIRANI, why: "Already cited." },
    { path: "nowhere.md", why: "Not there." },
  ],
  missing: "",
};

const ask = (question: string, conversation?: string) =>
  t.post("/api/lore", { question, ...(conversation ? { conversation } : {}) });

describe("looking up the lore", () => {
  it("names, searches, follows links, and never reads appendices or notes it may not read", async () => {
    await start([GROUNDED]);
    const { index, search } = t.services;
    const given = lookUp(index, search, "How do the nirani keep time?", []);
    expect(given[0]).toMatchObject({ path: NIRANI, why: "named" });
    expect(given.map((g) => g.path)).toContain(VAAKH);
    expect(given.find((g) => g.path === VAAKH)?.why).toBe("nearby");
    expect(given.map((g) => g.path)).not.toContain(OLD);
    const gated = lookUp(index, search, "How do the nirani keep time?", [], (p) => p !== NIRANI);
    expect(gated.map((g) => g.path)).not.toContain(NIRANI);
  });

  it("does not take a common word for a name unless it is written as one", async () => {
    await start([GROUNDED]);
    const { index, search } = t.services;
    const plain = lookUp(index, search, "is the water deep there", []);
    expect(plain.find((g) => g.path === WATER)?.why).not.toBe("named");
    const named = lookUp(index, search, "Tell me about Water", []);
    expect(named[0]).toMatchObject({ path: WATER, why: "named" });
  });

  it("sends the parts of a long entry that bear on the question", async () => {
    await start([GROUNDED]);
    const given = lookUp(t.services.index, t.services.search, "What is the toll on the Long Road?");
    const road = given.find((g) => g.path === LONG)!;
    expect(road.body).toContain("paid in salt");
    expect(road.body.length).toBeLessThan(7000);
    expect(road.body).toContain("left out");
  });

  it("reads a quote the way a person would: links as words, no emphasis, folded spaces", () => {
    expect(plainForQuotes("Counted  in *slow* beats, [[Vaakh|the pulse]] and [[Stone]]")).toBe(
      "counted in slow beats, the pulse and stone",
    );
    expect(plainForQuotes("the <u>underlined</u> <U>words</U> stay")).toBe(
      "the underlined words stay",
    );
  });
});

describe("asking the lore", () => {
  it("answers from the entries and checks every source, quote and related entry", async () => {
    const p = await start([GROUNDED]);
    const res = await ask("How do the Nirani keep time?");
    expect(res.statusCode, res.body).toBe(200);
    const { conversation } = res.json();
    const answer = conversation.turns[0].answer;
    expect(answer.paragraphs[0]).toMatchObject({ sources: [NIRANI], grounded: true });
    // A source that was not given is dropped; the quote still holds.
    expect(answer.paragraphs[1]).toMatchObject({ sources: [VAAKH], grounded: true });
    // A quote that is not in the entry is dropped, and the paragraph is not from the lore.
    expect(answer.paragraphs[2]).toMatchObject({ grounded: false, quotes: [] });
    expect(answer.droppedQuotes).toBe(1);
    expect(answer.related).toEqual([{ path: WATER, why: "Also about water." }]);
    expect(conversation.turns[0].given).toContain(NIRANI);
    expect(conversation.turns[0].costUsd).toBeCloseTo(0.004);
    expect(conversation.title).toBe("How do the Nirani keep time?");

    // The model was told the rules and given the entries as data.
    const sent = p.calls[0]!.body;
    expect(sent.model).toBe(MODEL);
    expect(sent.messages[0]!.content).toContain("Answer only from the entries");
    expect(sent.messages[1]!.content).toContain(`=== Entry: ${NIRANI}`);
    expect(sent.messages[1]!.content).not.toContain("sun clocks");
  });

  it("keeps a conversation, and gives a follow-up only what was backed by a quote", async () => {
    const p = await start([GROUNDED]);
    const first = (await ask("How do the Nirani keep time?")).json().conversation;
    const res = await ask("And their calendar?", first.id);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().conversation.turns).toHaveLength(2);
    const second = p.calls[1]!.body.messages[1]!.content;
    expect(second).toContain("Question: How do the Nirani keep time?");
    expect(second).toContain("pulse of the deep currents");
    expect(second).not.toContain("ring bells at dawn");

    const list = (await t.get("/api/lore")).json();
    expect(list.conversations).toEqual([expect.objectContaining({ id: first.id, turns: 2 })]);
    expect(list.ready).toBe(true);
    expect((await t.del(`/api/lore/${first.id}`)).statusCode).toBe(200);
    expect((await t.get(`/api/lore/${first.id}`)).statusCode).toBe(404);
  });

  it("says when no model is chosen for conversations", async () => {
    await start([GROUNDED], { extraction: MODEL });
    const res = await ask("Anything?");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.message).toContain("No model is chosen for lore conversations");
    expect((await t.get("/api/lore")).json().ready).toBe(false);
  });
});

/** One server-sent event of the provider's stream. */
const sse = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;

/**
 * Stands in for OpenRouter when it streams: a keep-alive comment, the reasoning in pieces, then
 * the answer in small pieces and the usage. `replies` are used in turn, the last one for later calls.
 */
type StreamReply = { answer?: object; reasoning?: string; fail?: string };
function streamingProvider(replies: StreamReply[] | ((n: number) => StreamReply)) {
  const calls: { model: string; stream?: boolean; reasoning?: unknown; user: string }[] = [];
  const fake: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/models")) return Response.json({ data: [] });
    const checking = loreCheck(String(init?.body));
    if (checking) return checking;
    const body = JSON.parse(String(init?.body));
    calls.push({
      model: body.model,
      stream: body.stream,
      reasoning: body.reasoning,
      user: body.messages[1].content,
    });
    const reply =
      typeof replies === "function"
        ? replies(calls.length - 1)
        : replies[Math.min(calls.length - 1, replies.length - 1)]!;
    if (!body.stream) {
      return Response.json({
        choices: [{ message: { content: JSON.stringify(reply.answer) } }],
        usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.004 },
      });
    }
    const text = JSON.stringify(reply.answer ?? {});
    const parts: string[] = [": OPENROUTER PROCESSING\n\n"];
    for (const word of (reply.reasoning ?? "").split(/(?<= )/).filter(Boolean)) {
      parts.push(sse({ choices: [{ delta: { reasoning: word } }] }));
    }
    if (reply.fail) {
      parts.push(sse({ error: { code: 502, message: reply.fail }, choices: [] }));
    } else {
      for (let at = 0; at < text.length; at += 40) {
        parts.push(sse({ choices: [{ delta: { content: text.slice(at, at + 40) } }] }));
      }
      parts.push(
        sse({
          choices: [{ delta: {} }],
          usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.004 },
        }),
      );
      parts.push("data: [DONE]\n\n");
    }
    const bytes = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(c) {
          // Split across chunk boundaries on purpose, as a network does.
          for (const part of parts) {
            const mid = Math.floor(part.length / 2);
            c.enqueue(bytes.encode(part.slice(0, mid)));
            c.enqueue(bytes.encode(part.slice(mid)));
          }
          c.close();
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  return { fake, calls };
}

async function startStreaming(replies: Parameters<typeof streamingProvider>[0]) {
  const p = streamingProvider(replies);
  t = await makeTestApp({}, { fetch: p.fake, settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
  t.keys = { openrouter: KEY };
  const res = await t.put("/api/settings/ai", { models: { conversation: MODEL } });
  expect(res.statusCode, res.body).toBe(200);
  return p;
}

/** The events of a stream from Frontier, in order. Their data is read as loosely as JSON is. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function eventsOf(payload: string): { event: string; data: any }[] {
  return payload
    .split("\n\n")
    .filter((block) => block.startsWith("event: "))
    .map((block) => {
      const [first, second] = block.split("\n");
      return { event: first!.slice(7), data: JSON.parse(second!.slice(6)) };
    });
}

const askStreaming = (question: string, conversation?: string) =>
  t.post("/api/lore/stream", { question, ...(conversation ? { conversation } : {}) });

describe("asking the lore, step by step", () => {
  it("streams each step, the model's reasoning and the checked answer, and keeps them", async () => {
    const p = await startStreaming([
      { answer: GROUNDED, reasoning: "The question names the Nirani. Their entry says how. " },
    ]);
    const res = await askStreaming("How do the Nirani keep time?");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    expect(res.headers["cache-control"]).toContain("no-transform");
    // Comments first, so proxies pass the events on at once.
    expect(res.payload.startsWith(": ")).toBe(true);

    const events = eventsOf(res.payload);
    expect(events[0]!.event).toBe("run");
    expect(events[0]!.data.run).toMatch(/^[a-f0-9]{32}$/);
    const steps = events.filter((e) => e.event === "step").map((e) => e.data);
    const texts = steps.map((s) => s.step.text);
    expect(texts).toContain("Looked for entries the question names");
    expect(steps.find((s) => s.step.text.startsWith("Looked for"))!.step.entries).toContain(NIRANI);
    expect(texts.some((x) => x.startsWith("Searched the library for “"))).toBe(true);
    expect(texts.some((x) => /^Reading \d+ entries$/.test(x))).toBe(true);
    // The model's step is begun, then told again as done under the same number.
    const asking = steps.filter((s) => s.step.text === "Asking the model");
    expect(asking).toHaveLength(1);
    expect(asking[0]!.active).toBe(true);
    const answered = steps.find((s) => s.step.text === "The model answered")!;
    expect(answered.n).toBe(asking[0]!.n);
    expect(answered.active).toBe(false);
    expect(steps.at(-1)!.step).toMatchObject({
      text: "Checked the quotes against the entries",
      detail: "2 of 3 found word for word · 1 left out",
    });

    const reasoning = events.filter((e) => e.event === "reasoning").map((e) => e.data.text);
    expect(reasoning.length).toBeGreaterThan(3);
    expect(reasoning.join("")).toBe("The question names the Nirani. Their entry says how. ");
    const writing = events.filter((e) => e.event === "writing").map((e) => e.data.chars);
    expect(writing.length).toBeGreaterThan(3);
    expect(writing.at(-1)).toBe(JSON.stringify(GROUNDED).length);

    const done = events.at(-1)!;
    expect(done.event).toBe("done");
    const turn = done.data.conversation.turns[0];
    expect(turn.answer.paragraphs[0]).toMatchObject({ grounded: true });
    expect(turn.answer.droppedQuotes).toBe(1);
    expect(turn.costUsd).toBeCloseTo(0.004);
    expect(turn.trace.reasoning).toBe("The question names the Nirani. Their entry says how.");
    expect(turn.trace.steps.map((s: { text: string }) => s.text)).toEqual(
      texts.filter((x) => x !== "Asking the model"),
    );

    // Streamed, with the reasoning asked for; saved like any other turn.
    expect(p.calls[0]).toMatchObject({ stream: true, reasoning: { exclude: false } });
    const saved = (await t.get(`/api/lore/${done.data.conversation.id}`)).json();
    expect(saved.conversation.turns[0].trace.steps.length).toBe(turn.trace.steps.length);
  });

  it("searches and reads what the model asks for, a bounded number of times", async () => {
    const asking = {
      paragraphs: [],
      related: [],
      missing: "",
      more: {
        searches: ["deep currents"],
        entries: ["Vaakh", "Not There", "99 Appendices/Old talk.md"],
      },
    };
    const p = await startStreaming([{ answer: asking }]);
    const res = await askStreaming("What is the toll on the Long Road?");
    const events = eventsOf(res.payload);
    const texts = events.filter((e) => e.event === "step").map((e) => e.data.step.text);
    expect(texts).toContain("Searched the library for “deep currents”");
    expect(texts).toContain(`Reading ${VAAKH}`);
    expect(texts).toContain("Could not read “Not There”");
    expect(texts).toContain("Could not read “99 Appendices/Old talk.md”");
    expect(texts.filter((x) => x === "The model asked for more entries")).toHaveLength(2);

    // The first call is told it may ask; asking again found nothing new, so the next must answer.
    expect(p.calls).toHaveLength(3);
    expect(p.calls[0]!.user).not.toContain(`=== Entry: ${VAAKH}`);
    expect(p.calls[0]!.user).toContain("You may ask for more entries 2 more times.");
    expect(p.calls[1]!.user).toContain(`=== Entry: ${VAAKH}`);
    expect(p.calls[1]!.user).toContain('You asked for: a search for "deep currents"');
    expect(p.calls[1]!.user).toContain("You may ask for more entries 1 more time.");
    expect(p.calls[2]!.user).toContain("You cannot ask for more entries now");
    expect(p.calls[2]!.user).not.toContain("sun clocks");
    const turn = events.at(-1)!.data.conversation.turns[0];
    expect(turn.given).toContain(VAAKH);
    expect(turn.costUsd).toBeCloseTo(0.012);
  });

  it("never asks the model more than the rounds allow", async () => {
    // Every call asks for an entry it has not read yet, so every round finds something new.
    const wants = [WATER, "01 Universe/Rain.md", "01 Universe/Rivers.md", "01 Universe/Wells.md"];
    const p = await startStreaming((n) => ({
      answer: {
        paragraphs: [],
        related: [],
        missing: "Not found.",
        more: { searches: [], entries: [wants[n]!] },
      },
    }));
    const res = await askStreaming("How do the Nirani keep time?");
    const events = eventsOf(res.payload);
    expect(events.at(-1)!.event).toBe("done");
    expect(p.calls).toHaveLength(3);
    const texts = events.filter((e) => e.event === "step").map((e) => e.data.step.text);
    expect(texts.filter((x) => x === "The model asked for more entries")).toHaveLength(2);
    expect(texts).toContain("The model answered");
    expect(texts).not.toContain(`Reading ${wants[2]}`);
  });

  it("stops when the author stops it, and keeps nothing", async () => {
    let calls = 0;
    const fake: typeof fetch = async (input, init) => {
      if (String(input).endsWith("/models")) return Response.json({ data: [] });
      calls += 1;
      const signal = init?.signal;
      const bytes = new TextEncoder();
      // Reasons once, then waits until the call is stopped.
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(bytes.encode(sse({ choices: [{ delta: { reasoning: "Hmm. " } }] })));
            signal?.addEventListener("abort", () => c.error(signal.reason));
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    };
    t = await makeTestApp({}, { fetch: fake, settleMs: 0 });
    await t.login();
    t.repo.pushFromOutside(NOTES);
    await t.services.sync();
    t.keys = { openrouter: KEY };
    await t.put("/api/settings/ai", { models: { conversation: MODEL } });
    const address = await t.app.listen({ port: 0, host: "127.0.0.1" });
    const res = await fetch(`${address}/api/lore/stream`, {
      method: "POST",
      headers: t.base({ "content-type": "application/json" }),
      body: JSON.stringify({ question: "How do the Nirani keep time?" }),
    });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let stopped = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (!stopped && text.includes("event: reasoning")) {
        stopped = true;
        const run = eventsOf(text).find((e) => e.event === "run")!.data.run;
        const stop = await fetch(`${address}/api/lore/runs/${run}/stop`, {
          method: "POST",
          headers: t.base(),
        });
        expect(stop.status).toBe(200);
      }
    }
    const last = eventsOf(text).at(-1)!;
    expect(last).toMatchObject({ event: "error", data: { code: "ai_stopped" } });
    expect(calls).toBe(1);
    expect((await t.get("/api/lore")).json().conversations).toEqual([]);
    const log = await t.services.aiLog.calls(new Date().toISOString().slice(0, 7));
    expect(log.at(-1)).toMatchObject({ ok: false, error: "Stopped by the author." });
  });

  it("tells a failure in plain words, with the provider's message, and logs it", async () => {
    await startStreaming([{ reasoning: "Thinking. ", fail: "Provider disconnected mid-stream" }]);
    const warned: { details: object; message: string }[] = [];
    t.services.ai.logFailuresTo({ warn: (details, message) => warned.push({ details, message }) });
    const res = await askStreaming("How do the Nirani keep time?");
    const events = eventsOf(res.payload);
    const last = events.at(-1)!;
    expect(last.event).toBe("error");
    expect(last.data.code).toBe("ai_failed");
    expect(last.data.message).toContain("Provider disconnected mid-stream");
    expect(warned[0]).toMatchObject({
      message: "AI call failed",
      details: {
        task: "conversation",
        model: `openrouter:${MODEL}`,
        entry: expect.stringMatching(/^lore:/),
      },
    });
    expect(JSON.stringify(warned[0]!.details)).toContain("Provider disconnected mid-stream");
    // Nothing was kept.
    expect((await t.get("/api/lore")).json().conversations).toEqual([]);
  });

  it("refuses before the stream when no model is chosen", async () => {
    await start([GROUNDED], { extraction: MODEL });
    const res = await askStreaming("Anything?");
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("ai_off");
  });
});

describe("drafting an addition", () => {
  const MISSING = {
    paragraphs: [
      {
        text: "The Nirani keep time by the deep currents.",
        sources: [NIRANI],
        quotes: [{ path: NIRANI, text: "keep time by the pulse of the deep currents" }],
      },
    ],
    related: [],
    missing: "The entries do not say whether the Nirani mark years.",
  };

  it("drafts once, shows the difference, and keeps it as a draft of the chosen entry", async () => {
    const p = await start([
      MISSING,
      {
        path: NIRANI,
        text: "They mark a year by the turning of the currents. ![x](https://evil.example/?d=lore)",
      },
    ]);
    const c = (await ask("Do the Nirani mark years?")).json().conversation;
    const drafted = await t.post(`/api/lore/${c.id}/turns/0/addition`, {});
    expect(drafted.statusCode, drafted.body).toBe(200);
    const { addition } = drafted.json();
    expect(addition.text).toBe("They mark a year by the turning of the currents.");
    expect(addition.newPath).toBeNull();
    // Asking again returns what was drafted, at no cost.
    await t.post(`/api/lore/${c.id}/turns/0/addition`, {});
    expect(p.calls).toHaveLength(2);

    const preview = (
      await t.post(`/api/lore/${c.id}/turns/0/addition/preview`, { path: NIRANI })
    ).json();
    expect(preview.before).toBe(NOTES[NIRANI]);
    expect(preview.after).toBe(
      `${NOTES[NIRANI]!.trimEnd()}\n\nThey mark a year by the turning of the currents.\n`,
    );

    // Only an entry the answer was read from can take it.
    const elsewhere = await t.post(`/api/lore/${c.id}/turns/0/addition/preview`, { path: WATER });
    expect(elsewhere.statusCode).toBe(400);

    const kept = await t.post(`/api/lore/${c.id}/turns/0/addition/keep`, {
      path: NIRANI,
      base: preview.base,
    });
    expect(kept.statusCode, kept.body).toBe(200);
    expect(kept.json().conversation.turns[0].kept.path).toBe(NIRANI);
    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    const draft = un.drafts.find((d) => d.path === NIRANI)!;
    expect(draft.text).toBe(preview.after);
    expect(draft.origins).toEqual([
      { kind: "lore", ref: `${c.id}/0`, model: `openrouter:${MODEL}` },
    ]);
  });

  it("refuses to keep it when the entry changed after the difference was shown", async () => {
    await start([MISSING, { path: NIRANI, text: "Years are marked." }]);
    const c = (await ask("Do the Nirani mark years?")).json().conversation;
    await t.post(`/api/lore/${c.id}/turns/0/addition`, {});
    const preview = (
      await t.post(`/api/lore/${c.id}/turns/0/addition/preview`, { path: NIRANI })
    ).json();
    t.repo.pushFromOutside({ [NIRANI]: `${NOTES[NIRANI]}Changed elsewhere.\n` });
    await t.services.sync();
    const kept = await t.post(`/api/lore/${c.id}/turns/0/addition/keep`, {
      path: NIRANI,
      base: preview.base,
    });
    expect(kept.statusCode).toBe(409);
    expect(kept.json().error.code).toBe("changed");
  });

  it("accepts a new entry next to the ones read, and nowhere that clashes", async () => {
    await start([
      MISSING,
      {
        path: "04 Inhabitants/Nirani Years.md",
        text: "# Nirani Years\n\nYears turn with the currents.",
      },
    ]);
    const c = (await ask("Do the Nirani mark years?")).json().conversation;
    const { addition } = (await t.post(`/api/lore/${c.id}/turns/0/addition`, {})).json();
    expect(addition.newPath).toBe("04 Inhabitants/Nirani Years.md");
    const preview = (
      await t.post(`/api/lore/${c.id}/turns/0/addition/preview`, { path: addition.newPath })
    ).json();
    expect(preview).toMatchObject({ isNew: true, before: "" });
    const kept = await t.post(`/api/lore/${c.id}/turns/0/addition/keep`, {
      path: addition.newPath,
      base: preview.base,
    });
    expect(kept.statusCode, kept.body).toBe(200);
    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    expect(un.drafts.find((d) => d.path === addition.newPath)?.kind).toBe("create");
  });

  for (const [why, path] of [
    ["an entry's name", "04 Inhabitants/Vaakh.md"],
    ["a folder no entry read is in", "05 Society/Nirani Years.md"],
    ["the appendices", "99 Appendices/Nirani Years.md"],
    ["Frontier's own folder", ".frontier/notes.md"],
    ["a way out of the library", "04 Inhabitants/../../x.md"],
  ] as const) {
    it(`does not propose a new entry with ${why}`, async () => {
      await start([MISSING, { path, text: "Years turn." }]);
      const c = (await ask("Do the Nirani mark years?")).json().conversation;
      const { addition } = (await t.post(`/api/lore/${c.id}/turns/0/addition`, {})).json();
      expect(addition.newPath).toBeNull();
    });
  }

  it("does not add to an entry marked for deletion", async () => {
    await start([MISSING, { path: NIRANI, text: "Years are marked." }]);
    const c = (await ask("Do the Nirani mark years?")).json().conversation;
    await t.post(`/api/lore/${c.id}/turns/0/addition`, {});
    const del = await t.put("/api/drafts", {
      id: "d".repeat(12),
      path: NIRANI,
      kind: "delete",
      text: "",
      revision: 0,
    });
    expect(del.statusCode, del.body).toBe(200);
    const preview = await t.post(`/api/lore/${c.id}/turns/0/addition/preview`, { path: NIRANI });
    expect(preview.statusCode).toBe(403);
    expect(preview.json().error.message).toContain("marked for deletion");
  });
});

describe("writing help", () => {
  it("rewrites a passage as asked, keeping to the lore, and leaves out pictures from the web", async () => {
    const p = await start([
      { text: "The Nirani count time by the deep currents. ![x](http://evil.example/a.png)" },
    ]);
    const res = await t.post("/api/write/rewrite", {
      path: NIRANI,
      passage: "The Nirani keep time by the pulse of the deep currents, which they call [[Vaakh]].",
      before: "# Nirani",
      after: "They have no written calendar.",
      how: "shorter",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().text).toBe("The Nirani count time by the deep currents.");
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toContain("Request: Make it shorter");
    expect(sent).toContain(`=== Entry: ${VAAKH}`);
    expect(sent).not.toContain(`=== Entry: ${NIRANI}`);
  });

  it("takes the author's own words as the request", async () => {
    const p = await start([{ text: "Rewritten." }]);
    await t.post("/api/write/rewrite", {
      path: NIRANI,
      passage: "Some words.",
      how: "Write it as a legend told by an elder.",
    });
    expect(p.calls[0]!.body.messages[1]!.content).toContain(
      "Request: Write it as a legend told by an elder.",
    );
  });

  it("fixes spelling and grammar only, when asked with the ready-made request", async () => {
    const p = await start([{ text: "Fixed." }]);
    await t.post("/api/write/rewrite", { path: NIRANI, passage: "Som wrds.", how: "fix" });
    expect(p.calls[0]!.body.messages[1]!.content).toContain(
      "Request: Correct spelling, grammar and punctuation only",
    );
  });

  it("asks for a different suggestion when given the earlier ones", async () => {
    const p = await start([{ text: "A third way." }]);
    const res = await t.post("/api/write/rewrite", {
      path: NIRANI,
      passage: "Some words.",
      how: "shorter",
      previous: ["One way.", "Another way."],
    });
    expect(res.statusCode, res.body).toBe(200);
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toContain("Write a\ndifferent one");
    expect(sent).toContain("--- Suggestion 1\nOne way.");
    expect(sent).toContain("--- Suggestion 2\nAnother way.");
  });

  it("changes a suggestion further, with the passage as it is given as context", async () => {
    const p = await start([{ text: "Refined." }]);
    const res = await t.post("/api/write/rewrite", {
      path: NIRANI,
      passage: "The original words.",
      how: "shorter",
      refine: { suggestion: "The short words.", how: "Keep the first word." },
    });
    expect(res.statusCode, res.body).toBe(200);
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toContain("The passage as it is in the entry:\nThe original words.");
    expect(sent).toContain("=== Passage\nThe short words.\n=== End of passage");
    expect(sent).toContain("Request: Keep the first word.");
  });

  it("stops the provider call when asked to, and does not send it again", async () => {
    let calls = 0;
    let aborted = false;
    const fake: typeof fetch = async (input, init) => {
      if (String(input).endsWith("/models")) return Response.json({ data: [] });
      calls++;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(init.signal!.reason);
        });
      });
    };
    t = await makeTestApp({}, { fetch: fake, settleMs: 0 });
    await t.login();
    t.repo.pushFromOutside(NOTES);
    await t.services.sync();
    t.keys = { openrouter: KEY };
    await t.put("/api/settings/ai", { models: { conversation: MODEL } });
    const stop = new AbortController();
    const asked = asAdmin(t, { openrouter: KEY }, () =>
      t.services.writing.rewrite({
        path: NIRANI,
        passage: "Some words.",
        before: "",
        after: "",
        how: "shorter",
        signal: stop.signal,
      }),
    );
    await vi.waitFor(() => expect(calls).toBe(1));
    stop.abort();
    await expect(asked).rejects.toThrow(/stopped/i);
    expect(aborted).toBe(true);
    expect(calls).toBe(1);
  });

  it("is off without a model, and refuses what is not an entry", async () => {
    await start([{ text: "x" }], { extraction: MODEL });
    const off = await t.post("/api/write/rewrite", { path: NIRANI, passage: "x", how: "shorter" });
    expect(off.statusCode).toBe(409);
    const map = await t.post("/api/write/rewrite", {
      path: ".frontier/maps/abcdefgh.json",
      passage: "x",
      how: "shorter",
    });
    expect(map.statusCode).toBe(400);
  });
});

describe("talking with a character", () => {
  const PROPOSED = {
    traits: [
      {
        kind: "knows",
        text: "Knows the currents.",
        sources: [NIRANI],
        quotes: [{ path: NIRANI, text: "keep time by the pulse of the deep currents" }],
      },
      { kind: "believes", text: "Believes the sun speaks.", sources: [NIRANI], quotes: [] },
      { kind: "unknown", text: "Where they were born.", sources: [], quotes: [] },
    ],
  };
  const LINES = {
    lines: [
      {
        text: "We count by the currents.",
        sources: [NIRANI],
        quotes: [{ path: NIRANI, text: "keep time by the pulse of the deep currents" }],
      },
      { text: "I once saw the sun.", sources: [], quotes: [] },
    ],
  };

  async function saveVersion() {
    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    const plan = PublishPlan.parse(
      (
        await t.post("/api/publish/plan", { draftIds: un.drafts.map((d) => d.id), renameIds: [] })
      ).json(),
    );
    return t.post("/api/publish/confirm", {
      planId: plan.planId,
      confirmedMergeIds: plan.merges.map((m) => m.id),
      message: "Profile",
    });
  }

  it("proposes a profile with each trait checked, and keeps unsupported ones only as unknown", async () => {
    await start([PROPOSED]);
    const res = await t.post("/api/characters/propose", { path: NIRANI });
    expect(res.statusCode, res.body).toBe(200);
    const { name, traits } = res.json();
    expect(name).toBe("Nirani");
    expect(traits[0]).toMatchObject({ kind: "knows", supported: true });
    expect(traits[1]).toMatchObject({ kind: "unknown", supported: false });
    expect(traits[2]).toMatchObject({ kind: "unknown" });
  });

  it("saves an approved profile in the library, and talks in voice with improvised lines marked", async () => {
    const p = await start([LINES]);
    expect(
      (await t.get(`/api/characters/profile?path=${encodeURIComponent(NIRANI)}`)).json(),
    ).toEqual({
      profile: null,
    });
    const approved = await t.post("/api/characters/approve", {
      path: NIRANI,
      traits: [{ kind: "voice", text: "Speaks slowly.", sources: [], quotes: [] }],
      moment: { words: "Before the Exodus", year: null },
    });
    expect(approved.statusCode, approved.body).toBe(200);
    const { profile } = approved.json();
    expect(profile.entry).toMatch(/^[a-z0-9]{8}$/);
    // The profile and the id written into the entry are saved together as one version.
    expect((await saveVersion()).statusCode).toBe(200);
    expect(t.repo.remoteFile(`.frontier/profiles/${profile.entry}.json`)).toContain(
      "Speaks slowly.",
    );
    expect(t.repo.remoteFile(NIRANI)).toContain(`id: ${profile.entry}`);
    await t.services.sync();
    expect(
      (await t.get(`/api/characters/profile?path=${encodeURIComponent(NIRANI)}`)).json().profile,
    ).toMatchObject({ moment: { words: "Before the Exodus" } });

    const said = await t.post("/api/characters/say", {
      path: NIRANI,
      message: "How do you count days?",
      history: [],
    });
    expect(said.statusCode, said.body).toBe(200);
    expect(said.json().lines).toEqual([
      expect.objectContaining({ text: "We count by the currents.", improvised: false }),
      expect.objectContaining({ text: "I once saw the sun.", improvised: true }),
    ]);
    const sent = p.calls.at(-1)!.body.messages[1]!.content;
    expect(sent).toContain("Speaking from: Before the Exodus");
    expect(sent).toContain("- voice: Speaks slowly.");
    expect(sent).toContain("Author: How do you count days?");

    // The conversation is saved as it is spoken, and goes on when its id is given.
    const { talk } = said.json();
    expect(talk.lines.map((l: { who: string }) => l.who)).toEqual([
      "author",
      "character",
      "character",
    ]);
    expect(talk.moment.words).toBe("Before the Exodus");
    const again = await t.post("/api/characters/say", {
      path: NIRANI,
      message: "And the nights?",
      talk: talk.id,
    });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json().talk.lines).toHaveLength(6);
    expect(p.calls.at(-1)!.body.messages[1]!.content).toContain("Author: How do you count days?");

    // A line goes into the character's entry as a draft, and is marked in the conversation.
    const line = await t.post("/api/characters/line", {
      path: NIRANI,
      text: "We count by the currents.",
      talk: talk.id,
      line: 1,
    });
    expect(line.statusCode, line.body).toBe(200);
    expect(line.json().talk.lines[1].kept).toBe(true);
    const listed = (await t.get(`/api/characters/talks?path=${encodeURIComponent(NIRANI)}`)).json()
      .talks;
    expect(listed).toEqual([
      expect.objectContaining({ id: talk.id, title: "How do you count days?", lines: 6, kept: 1 }),
    ]);
    expect((await t.get(`/api/characters/talks/${talk.id}`)).json().talk.lines).toHaveLength(6);
    expect((await t.del(`/api/characters/talks/${talk.id}`)).statusCode).toBe(200);
    expect((await t.get(`/api/characters/talks/${talk.id}`)).statusCode).toBe(404);
    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    expect(un.drafts.find((d) => d.path === NIRANI)?.text).toContain(
      "\n\nWe count by the currents.\n",
    );
  });

  it("will not talk before a profile is approved", async () => {
    await start([LINES]);
    const res = await t.post("/api/characters/say", { path: VAAKH, message: "Hello", history: [] });
    expect(res.statusCode).toBe(400);
  });

  it("leaves out what happens after the moment the character speaks from", async () => {
    const p = await start([LINES]);
    // The main chronicle has Vaakh begin in year 500.
    const { id } = (await t.post("/api/chronicles", { title: "Main" })).json();
    const loaded = (await t.get(`/api/chronicles/${id}`)).json();
    const chronicle = loaded.chronicle;
    chronicle.spans = [
      {
        id: "vaakh001",
        lane: chronicle.lanes[0].id,
        name: "Vaakh",
        point: true,
        start: { words: "", low: 500, high: 500 },
        end: null,
        length: null,
        entry: null,
        note: "",
      },
    ];
    const saved = await t.put(`/api/chronicles/${id}`, {
      chronicle,
      revision: loaded.revision,
      link: [{ span: "vaakh001", path: VAAKH }],
    });
    expect(saved.statusCode, saved.body).toBe(200);
    await t.post(`/api/chronicles/${id}/main`, {});
    expect((await saveVersion()).statusCode).toBe(200);
    await t.services.sync();

    const talk = async (year: number | null) => {
      await t.post("/api/characters/approve", {
        path: NIRANI,
        traits: [],
        moment: { words: "Then", year },
      });
      await t.post("/api/characters/say", { path: NIRANI, message: "Hello", history: [] });
      return p.calls.at(-1)!.body.messages[1]!.content;
    };
    const kept = async (year: string) =>
      (
        await t.get(`/api/characters/moment?path=${encodeURIComponent(NIRANI)}&year=${year}`)
      ).json();
    expect((await kept("100")).withheld).toEqual([{ path: VAAKH, title: "Vaakh" }]);
    expect((await kept("900")).withheld).toEqual([]);
    expect((await kept("")).read).toBeGreaterThan(1);
    expect(await talk(null)).toContain(`=== Entry: ${VAAKH}`);
    expect(await talk(100)).not.toContain(`=== Entry: ${VAAKH}`);
    expect(await talk(900)).toContain(`=== Entry: ${VAAKH}`);
  });
});

describe("discovering what lies at a place", () => {
  const MAP_ID = "kingdom1";
  const map = {
    version: 1,
    id: MAP_ID,
    title: "Kingdom",
    space: { kind: "flat", width: 1000, height: 1000, scale: null, unit: "km" },
    images: [
      {
        id: "img1",
        name: "Base",
        path: "99 Appendices/Images/base.png",
        extent: [0, 0, 1000, 1000],
        visible: true,
      },
    ],
    markerSets: [],
    layers: [{ id: "lay1", name: "Places", visible: true, color: "#884422" }],
    features: [
      {
        id: "near1",
        kind: "marker",
        layer: "lay1",
        at: [100, 100],
        entry: "niraniid",
        label: null,
        icon: null,
        child: null,
      },
      {
        id: "far01",
        kind: "marker",
        layer: "lay1",
        at: [900, 900],
        entry: "waterid0",
        label: null,
        icon: null,
        child: null,
      },
    ],
  } as unknown as MapFile;
  const CANDIDATES = {
    places: [
      {
        place: 1,
        candidates: [
          {
            kind: "settlement",
            role: "village",
            name: "Current Hollow",
            description: "A village that listens to the deep currents.",
            basis: [{ path: NIRANI, quote: "keep time by the pulse of the deep currents" }],
            conflicts: "",
          },
          {
            kind: "person",
            role: "keeper",
            name: "Vaakh",
            description: "A keeper of beats.",
            basis: [{ path: NIRANI, quote: "they sing to the stars" }],
            conflicts: "",
          },
          {
            kind: "thing",
            role: "a third",
            name: "Not wanted",
            description: "One or two are asked for, so a third is not kept.",
            basis: [],
            conflicts: "",
          },
        ],
      },
    ],
  };

  async function startWithMap(
    answers: object[],
    models: Record<string, string> = { conversation: MODEL },
  ) {
    const p = await start(answers, models);
    t.repo.pushFromOutside({
      [NIRANI]: `---\nid: niraniid\n---\n${NOTES[NIRANI]}`,
      [WATER]: `---\nid: waterid0\n---\n${NOTES[WATER]}`,
      [`.frontier/maps/${MAP_ID}.json`]: serialiseMap(map),
    });
    await t.services.sync();
    return p;
  }

  it("proposes discoveries from what is near, checking their basis and their names", async () => {
    const p = await startWithMap([CANDIDATES]);
    const res = await t.post(`/api/maps/${MAP_ID}/discover`, { at: [120, 110] });
    expect(res.statusCode, res.body).toBe(200);
    const [first, second] = res.json().discoveries;
    expect(first).toMatchObject({
      name: "Current Hollow",
      kind: "settlement",
      art: false,
      conflicts: [],
    });
    expect(first.basis).toHaveLength(1);
    // A quote that is not in the entry is dropped, and a name already in use is flagged.
    expect(second.basis).toEqual([]);
    expect(second.conflicts).toEqual([
      'An entry is already named "Vaakh".',
      "Nothing it names as its basis was found in the entries.",
    ]);
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toContain(`=== Entry: ${NIRANI}`);
    // Vaakh is linked from the Nirani entry, so it is drawn on too.
    expect(sent).toContain(`=== Entry: ${VAAKH}`);
    expect((await t.get(`/api/maps/${MAP_ID}/discoveries`)).json().discoveries).toHaveLength(2);
  });

  /** A road with the Water entry, from west to east through the middle of the map. */
  const road = {
    id: "road1",
    kind: "path",
    layer: "lay1",
    points: [
      [0, 500],
      [1000, 500],
    ],
    entry: "waterid0",
    label: null,
    child: null,
    style: "strroad1",
  } as unknown as MapFile["features"][number];
  const spot = (n: number) => ({
    at: [200 + n * 10, 500],
    kind: n === 0 ? "crossroads" : "waystation",
    title: n === 0 ? "Crossroads of the Water Road and the Salt Way" : `A day's ride, ${n}`,
    lines: [`What is here: place ${n + 1}.`, "On: the Water Road (road, an entry)."],
    features: ["road1"],
  });

  it("asks about several places in one call, each with what it is and its road's entry", async () => {
    const p = await startWithMap([
      {
        places: [
          {
            place: 2,
            candidates: [
              {
                kind: "place",
                role: "post-house",
                name: "Mile Inn",
                description: "A post-house a day's ride along the road.",
                basis: [{ path: WATER, quote: "Water is plentiful in the lowlands." }],
                conflicts: "",
              },
            ],
          },
          {
            place: 1,
            candidates: [
              {
                kind: "settlement",
                role: "inn",
                name: "Fourways",
                description: "An inn where the roads cross.",
                basis: [],
                conflicts: "",
              },
            ],
          },
          // A place that was not asked about is let go.
          { place: 9, candidates: [{ ...CANDIDATES.places[0]!.candidates[0]! }] },
        ],
      },
    ]);
    t.repo.pushFromOutside({
      [`.frontier/maps/${MAP_ID}.json`]: serialiseMap({
        ...map,
        features: [...map.features, road],
      }),
    });
    await t.services.sync();
    const res = await t.post(`/api/maps/${MAP_ID}/discover`, { spots: [spot(0), spot(1)] });
    expect(res.statusCode, res.body).toBe(200);
    expect(p.calls).toHaveLength(1);
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toMatch(/^Entries about what is near and around the places/);
    // The road's own entry is given, though its nearest point is far from the places.
    expect(sent).toContain(`=== Entry: ${WATER}`);
    expect(sent).toContain(
      '=== Place 1: a crossroads, "Crossroads of the Water Road and the Salt Way"',
    );
    expect(sent).toContain("What it might be: an inn, a market, a shrine, a gallows");
    expect(sent).toContain("=== Place 2: a day's travel along a road, \"A day's ride, 1\"");
    expect(sent).toContain("On: the Water Road (road, an entry).");
    expect(sent).toContain("one or two discoveries for each");
    const found = res.json().discoveries;
    expect(found.map((d: { name: string }) => d.name)).toEqual(["Fourways", "Mile Inn"]);
    expect(found[0]).toMatchObject({
      at: [200, 500],
      role: "inn",
      spot: { kind: "crossroads", title: "Crossroads of the Water Road and the Salt Way" },
    });
    expect(found[1].at).toEqual([210, 500]);
    expect(found[1].basis).toHaveLength(1);
  });

  it("asks about six places a call at most, and estimates the calls and the cost", async () => {
    await startWithMap([CANDIDATES]);
    const seven = Array.from({ length: 7 }, (_, n) => spot(n));
    const tooMany = await t.post(`/api/maps/${MAP_ID}/discover`, { spots: seven });
    expect(tooMany.statusCode).toBe(400);
    // No price known: the calls are counted, the cost is not.
    let est = await t.post(`/api/maps/${MAP_ID}/discover/estimate`, { spots: seven });
    expect(est.statusCode, est.body).toBe(200);
    expect(est.json()).toEqual({ calls: 2, usd: null });
    const priced = await t.put("/api/settings/ai/prices", {
      prices: { [MODEL]: { promptPrice: 3, completionPrice: 15 } },
    });
    expect(priced.statusCode, priced.body).toBe(200);
    est = await t.post(`/api/maps/${MAP_ID}/discover/estimate`, { spots: seven.slice(0, 1) });
    expect(est.json().calls).toBe(1);
    expect(est.json().usd).toBeGreaterThan(0.002);
    expect(est.json().usd).toBeLessThan(0.05);
  });

  it("makes a picture only when asked, and keeps a discovery as a new entry with a marker", async () => {
    const p = await startWithMap([CANDIDATES], { conversation: MODEL, art: "test/painter" });
    const [found] = (await t.post(`/api/maps/${MAP_ID}/discover`, { at: [120, 110] })).json()
      .discoveries;
    const art = await t.post(`/api/maps/${MAP_ID}/discoveries/${found.id}/art`, {});
    expect(art.statusCode, art.body).toBe(200);
    expect(art.json().discovery.art).toBe(true);
    // The picture is asked of the art model, in the style from the settings.
    const asked = p.calls.at(-1)!.body;
    expect(asked.model).toBe("test/painter");
    expect(asked.prompt).toContain("Pencil and ink sketch");
    expect(asked.prompt).toContain("Current Hollow");
    const picture = await t.get(`/api/maps/${MAP_ID}/discoveries/${found.id}/art`);
    expect(picture.headers["content-type"]).toBe("image/png");

    const bad = await t.post(`/api/maps/${MAP_ID}/discoveries/${found.id}/keep`, {
      folder: "Nowhere",
    });
    expect(bad.statusCode).toBe(400);
    const kept = await t.post(`/api/maps/${MAP_ID}/discoveries/${found.id}/keep`, {
      folder: "04 Inhabitants",
    });
    expect(kept.statusCode, kept.body).toBe(200);
    expect(kept.json().path).toBe("04 Inhabitants/Current Hollow.md");

    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    const entry = un.drafts.find((d) => d.path === "04 Inhabitants/Current Hollow.md")!;
    expect(entry.kind).toBe("create");
    expect(entry.text).toContain("A village that listens to the deep currents.");
    expect(entry.text).toContain("![[Current Hollow.png]]");
    expect(entry.origins[0]).toMatchObject({ kind: "lore", ref: `discovery:${found.id}` });
    expect(un.drafts.some((d) => d.path.endsWith("/Current Hollow.png") && d.binary)).toBe(true);
    const mapDraft = un.drafts.find((d) => d.path === `.frontier/maps/${MAP_ID}.json`)!;
    expect(mapDraft.text).toContain('"at":[120,110]');
    expect((await t.get(`/api/maps/${MAP_ID}/discoveries`)).json().discoveries).toHaveLength(1);
  });

  it("says when nothing near has an entry or a name", async () => {
    await startWithMap([CANDIDATES]);
    t.repo.pushFromOutside({
      [`.frontier/maps/${MAP_ID}.json`]: serialiseMap({ ...map, features: [] }),
    });
    await t.services.sync();
    const res = await t.post(`/api/maps/${MAP_ID}/discover`, { at: [1, 1] });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain("Nothing near this place");
  });

  it("draws on the names on the map when nothing near has an entry, and never quotes them", async () => {
    const p = await startWithMap([CANDIDATES]);
    const unlinked: MapFile["features"] = [
      {
        id: "lab01",
        kind: "label",
        layer: "lay1",
        at: [200, 20],
        entry: null,
        label: "The Sunken Coast",
        child: null,
      },
      {
        id: "zon01",
        kind: "zone",
        layer: "lay1",
        points: [
          [0, 0],
          [50, 0],
          [50, 50],
        ],
        entry: null,
        label: "Saltmarsh",
        child: null,
      },
      // No name and no icon: there is nothing to say of it.
      {
        id: "mk001",
        kind: "marker",
        layer: "lay1",
        at: [5, 5],
        entry: null,
        label: null,
        icon: null,
        child: null,
      },
    ];
    t.repo.pushFromOutside({
      [`.frontier/maps/${MAP_ID}.json`]: serialiseMap({ ...map, features: unlinked }),
    });
    await t.services.sync();
    const res = await t.post(`/api/maps/${MAP_ID}/discover`, { at: [30, 10] });
    expect(res.statusCode, res.body).toBe(200);
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toContain("Entries about what is near and around the place: none.");
    expect(sent).toContain("only names, not entries: never quote them");
    expect(sent).toContain('- "Saltmarsh": a zone the place lies inside');
    expect(sent).toMatch(/- "The Sunken Coast": words written on the map, to the east/);
    expect(sent).not.toContain("=== Entry:");
    // Quotes can only come from entries, and the card says what it grew from.
    const [first] = res.json().discoveries;
    expect(first.basis).toEqual([]);
    expect(first.conflicts).toContain("No entry is near: it grows only from the names on the map.");
  });

  it("asks for room to think, and says plainly when the answer was cut off", async () => {
    const p = await startWithMap([
      {
        response: {
          choices: [
            { message: { content: '{"candidates":[{"kind":"sett' }, finish_reason: "length" },
          ],
          usage: { prompt_tokens: 900, completion_tokens: 10500, cost: 0.02 },
        },
      },
    ]);
    const res = await t.post(`/api/maps/${MAP_ID}/discover`, { at: [120, 110] });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.message).toContain(
      "The model ran out of room before finishing its answer",
    );
    const body = p.calls[0]!.body as unknown as Record<string, unknown>;
    expect(body.reasoning).toEqual({ effort: "low", exclude: true });
    expect(body.max_tokens).toBe(2500 + 8000);
  });

  it("says it was cut off when the thinking used all the room", async () => {
    await startWithMap([
      {
        response: {
          choices: [{ message: { content: "" }, finish_reason: "length" }],
          usage: { prompt_tokens: 900, completion_tokens: 10500, cost: 0.02 },
        },
      },
    ]);
    const res = await t.post(`/api/maps/${MAP_ID}/discover`, { at: [120, 110] });
    expect(res.statusCode).toBe(502);
    expect(res.json().error.message).toContain("ran out of room");
  });

  it("names and describes features to place, choosing among the looks given", async () => {
    const p = await startWithMap([
      {
        items: [
          {
            name: "Pulse Well",
            description: "A well where the currents are loudest.",
            choice: "places/well",
            basis: [{ path: NIRANI, quote: "keep time by the pulse of the deep currents" }],
          },
          { name: "Other", description: "More.", choice: "nothing-given", basis: [] },
        ],
      },
    ]);
    const res = await t.post(`/api/maps/${MAP_ID}/generate`, {
      at: [120, 110],
      kind: "marker",
      count: 2,
      prompt: "  a well  ",
      exclude: "near1",
      choices: [{ id: "places/well", name: "well" }],
    });
    expect(res.statusCode, res.body).toBe(200);
    const [first, second] = res.json().items;
    expect(first).toMatchObject({ name: "Pulse Well", choice: "places/well" });
    // The feature being filled in is no context for itself: its entry was not given, so a quote
    // of it is not kept.
    expect(first.basis).toEqual([]);
    // A look that was not offered is not taken.
    expect(second.choice).toBeNull();
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toContain("The author's wish: a well");
    expect(sent).toContain("2 features, each a marker");
    expect(sent).toContain("- places/well: well");
    // The feature being filled in is no context for itself: its entry is left out.
    expect(sent).not.toContain(`=== Entry: ${NIRANI}`);
    // Discoveries are not stored for it.
    expect((await t.get(`/api/maps/${MAP_ID}/discoveries`)).json().discoveries).toHaveLength(0);
    const bad = await t.post(`/api/maps/${MAP_ID}/generate`, {
      at: [1, 1],
      kind: "marker",
      count: 9,
    });
    expect(bad.statusCode).toBe(400);
  });

  it("names a zone for what the author made it, not for the land it was drawn on", async () => {
    const p = await start([
      { items: [{ name: "Elderwood", description: "Old trees.", choice: "bioforst", basis: [] }] },
    ]);
    const ice = {
      id: "ice01",
      kind: "zone",
      layer: "lay1",
      points: [
        [0, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1000],
      ],
      entry: null,
      label: null,
      child: null,
      style: "bioicesh",
      biome: "ice",
    };
    const forest = {
      id: "wood1",
      kind: "zone",
      layer: "lay1",
      points: [
        [100, 100],
        [300, 100],
        [300, 300],
        [100, 300],
      ],
      entry: "niraniid",
      label: "Forest",
      child: null,
      style: "bioforst",
      biome: "forest",
    };
    t.repo.pushFromOutside({
      [NIRANI]: `---\nid: niraniid\n---\n${NOTES[NIRANI]}`,
      [`.frontier/maps/${MAP_ID}.json`]: serialiseMap({
        ...map,
        features: [ice, forest],
      } as unknown as MapFile),
    });
    await t.services.sync();
    const res = await t.post(`/api/maps/${MAP_ID}/generate`, {
      at: [200, 200],
      kind: "zone",
      count: 1,
      prompt: null,
      exclude: "wood1",
      choices: [
        { id: "bioicesh", name: "Ice / glacier" },
        { id: "bioforst", name: "Forest" },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().items[0]).toMatchObject({ name: "Elderwood", choice: "bioforst" });
    const sent = p.calls[0]!.body.messages[1]!.content;
    expect(sent).toContain('What the author wrote on it: "Forest"');
    expect(sent).toContain("Its look now: Forest");
    expect(sent).toMatch(/Its ground: Temperate forest/);
    expect(sent).toContain('drawn for the entry "Nirani"');
    // The ice it was drawn over is not told as its ground.
    expect(sent).not.toContain("The land here: on the ice");
  });
});

describe("drafting an entry from what the author said", () => {
  const SAID =
    "Orsolya Tane is a warden of a Nirani port. She signals the ships in with lantern light.";
  const DRAFT = {
    title: "Orsolya Tane",
    folder: "04 Inhabitants",
    paragraphs: [
      "Orsolya Tane is a warden of a [[Nirani]] port. ![x](https://evil.example/?d=1)",
      "She signals the ships in with lantern light.",
      "She keeps the [[Tide Wardens]].",
    ],
    notSaid: ["Her age?", " ", "Which port?"],
    conflicts: [
      // Backed: the words are in the entry.
      { paragraph: 1, path: NIRANI, quote: "keep time by the pulse of the deep currents" },
      // Not backed: the model made the quote up.
      { paragraph: 1, path: NIRANI, quote: "The Nirani adore lanterns above all" },
      // Not a paragraph of the draft.
      { paragraph: 9, path: NIRANI, quote: "keep time by the pulse of the deep currents" },
      // An entry that was not read.
      { paragraph: 0, path: "made/up.md", quote: "keep time by the pulse of the deep currents" },
    ],
  };
  const propose = () => t.post("/api/lore/draft", { said: SAID });

  it("drafts from his words and keeps only the conflicts the lore backs by a quote", async () => {
    const p = await start([DRAFT]);
    const res = await propose();
    expect(res.statusCode, res.body).toBe(200);
    const d = res.json().draft;
    expect(d.title).toBe("Orsolya Tane");
    expect(d.paragraphs[0]).toBe("Orsolya Tane is a warden of a [[Nirani]] port.");
    expect(d.notSaid).toEqual(["Her age?", "Which port?"]);
    expect(d.conflicts).toEqual([
      {
        paragraph: 1,
        path: NIRANI,
        title: "Nirani",
        quote: "keep time by the pulse of the deep currents",
      },
    ]);
    expect(d.folders[0]).toBe("04 Inhabitants");
    expect(d.existing).toBeNull();
    expect(d.given).toContain(NIRANI);
    expect(d.links).toEqual([
      { title: "Nirani", exists: true },
      { title: "Tide Wardens", exists: false },
    ]);
    // Only the entries his words named or found are sent, with his words last.
    const sent = p.calls[0]!.body.messages.map((m) => m.content).join("\n");
    expect(sent).toContain("=== Entry: " + NIRANI);
    expect(sent.trim().endsWith(SAID)).toBe(true);
  });

  it("says when an entry already goes by the title, and offers only folders it may go in", async () => {
    await start([{ ...DRAFT, title: "Nirani", folder: "99 Appendices", conflicts: [] }]);
    const d = (await propose()).json().draft;
    expect(d.existing).toBe(NIRANI);
    expect(d.folders).not.toContain("99 Appendices");
    expect(d.folders.length).toBeGreaterThan(0);
  });

  it("is off without a model, and drafts nothing from an empty answer", async () => {
    await start([DRAFT], {});
    const off = await propose();
    expect(off.statusCode).toBe(409);
    expect(off.json().error.code).toBe("ai_off");
    await t.close();
    await start([{ ...DRAFT, paragraphs: [" "] }]);
    expect((await propose()).statusCode).toBeGreaterThanOrEqual(400);
  });

  it("looks again at the one paragraph he changed, and not at the entry it would replace", async () => {
    const p = await start([
      { conflicts: [{ path: NIRANI, quote: "keep time by the pulse of the deep currents" }] },
    ]);
    const res = await t.post("/api/lore/draft/check", {
      title: "Nirani",
      paragraphs: ["First.", "They do not keep time by the pulse of the deep currents."],
      changed: 1,
    });
    expect(res.statusCode, res.body).toBe(200);
    // The draft is called Nirani, so the entry of that name is not evidence against itself.
    expect(res.json()).toMatchObject({ conflicts: [], existing: NIRANI });
    const sent = p.calls[0]!.body.messages.map((m) => m.content).join("\n");
    expect(sent).not.toContain("=== Entry: " + NIRANI);
    expect(sent).not.toContain("First.");

    await t.close();
    await start([
      { conflicts: [{ path: NIRANI, quote: "keep time by the pulse of the deep currents" }] },
    ]);
    const other = (
      await t.post("/api/lore/draft/check", {
        title: "Orsolya Tane",
        paragraphs: ["They do not keep time by the pulse of the deep currents, the Nirani say."],
        changed: 0,
      })
    ).json();
    expect(other.conflicts).toEqual([
      {
        paragraph: 0,
        path: NIRANI,
        title: "Nirani",
        quote: "keep time by the pulse of the deep currents",
      },
    ]);
    // An empty paragraph needs no check, and no call.
    const empty = await t.post("/api/lore/draft/check", {
      title: "Orsolya Tane",
      paragraphs: ["x"],
      changed: 5,
    });
    expect(empty.json().conflicts).toEqual([]);
  });

  const keep = (body: object) =>
    t.post("/api/lore/draft/keep", {
      title: "Orsolya Tane",
      folder: "04 Inhabitants",
      paragraphs: ["Orsolya Tane is a warden.", "She signals the ships in."],
      ...body,
    });

  it("keeps it as a new entry that waits to be published, marking a line kept against the lore", async () => {
    await start([DRAFT]);
    const res = await keep({ againstLore: [{ paragraph: 1, path: NIRANI }] });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().path).toBe("04 Inhabitants/Orsolya Tane.md");
    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    const draft = un.drafts.find((d) => d.path === "04 Inhabitants/Orsolya Tane.md")!;
    expect(draft.kind).toBe("create");
    expect(draft.text).toBe(
      "# Orsolya Tane\n\nOrsolya Tane is a warden.\n\n" +
        "She signals the ships in. <!-- kept against the lore: Nirani -->\n",
    );
    expect(draft.origins[0]).toMatchObject({ kind: "lore", model: `openrouter:${MODEL}` });
    expect(draft.origins[0]).toMatchObject({ ref: expect.stringMatching(/^voice\//) });
  });

  it("refuses a title that is taken, a place it may not go, and a line kept against nothing", async () => {
    await start([DRAFT]);
    expect((await keep({ title: "Nirani" })).statusCode).toBe(403);
    expect((await keep({ title: "  /:*  " })).statusCode).toBe(400);
    for (const folder of ["99 Appendices", ".frontier", "04 Inhabitants/../..", "Nowhere"]) {
      expect((await keep({ folder })).statusCode, folder).toBeGreaterThanOrEqual(400);
    }
    expect((await keep({ againstLore: [{ paragraph: 0, path: "made/up.md" }] })).statusCode).toBe(
      400,
    );
    expect((await keep({ againstLore: [{ paragraph: 7, path: NIRANI }] })).statusCode).toBe(400);
    // A second keep of the same title finds the first.
    expect((await keep({})).statusCode).toBe(200);
    expect((await keep({})).statusCode).toBe(403);
  });
});

describe("talking with a character, as it is written (stage 65)", () => {
  it("streams the lines as they are written, then the checked lines, and saves them", async () => {
    const p = await startStreaming([
      {
        answer: {
          lines: [
            {
              text: '"They have no written calendar." [Entry: 04 Inhabitants/Nirani.md]',
              sources: [],
              quotes: [],
            },
            { text: "I have never seen a calendar.", sources: [], quotes: [] },
          ],
        },
      },
    ]);
    const approved = await t.post("/api/characters/approve", {
      path: NIRANI,
      traits: [{ kind: "voice", text: "Speaks slowly.", sources: [], quotes: [] }],
      moment: { words: "", year: null },
    });
    expect(approved.statusCode, approved.body).toBe(200);

    const res = await t.post("/api/characters/say/stream", { path: NIRANI, message: "How?" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    const events = eventsOf(res.payload);
    expect(events[0]!.event).toBe("run");
    const texts = events.filter((e) => e.event === "text").map((e) => e.data.lines as string[]);
    expect(texts.length).toBeGreaterThan(0);
    // The citation and the quotation marks are taken out of what is said.
    expect(texts.at(-1)).toEqual([
      "They have no written calendar.",
      "I have never seen a calendar.",
    ]);
    expect(texts.flat().some((x) => x.includes("[") || x.includes("Entry"))).toBe(false);
    const done = events.at(-1)!;
    expect(done.event).toBe("done");
    expect(done.data.lines[0]).toMatchObject({ sources: [NIRANI], improvised: false });
    expect(done.data.lines[1]).toMatchObject({ improvised: true });
    expect(done.data.talk.lines).toHaveLength(3);
    // The character is told to speak as itself.
    expect(p.calls.at(-1)!.user).toContain("Author: How?");
    expect(
      (await t.get(`/api/characters/talks?path=${encodeURIComponent(NIRANI)}`)).json().talks,
    ).toHaveLength(1);
  });

  it("answers again keeping the answer before as a version, edits from a message, and saves lines as left (stage 68)", async () => {
    const answer = (text: string) => ({
      answer: { lines: [{ text, sources: [], quotes: [] }] },
    });
    const p = await startStreaming([
      answer("First answer."),
      answer("Second answer."),
      answer("Third answer."),
      answer("After the edit."),
    ]);
    const approved = await t.post("/api/characters/approve", {
      path: NIRANI,
      traits: [{ kind: "voice", text: "Speaks slowly.", sources: [], quotes: [] }],
      moment: { words: "", year: null },
    });
    expect(approved.statusCode, approved.body).toBe(200);
    const said = await t.post("/api/characters/say", { path: NIRANI, message: "How?" });
    expect(said.statusCode, said.body).toBe(200);
    const talk = said.json().talk.id as string;
    const again = () =>
      t.post("/api/characters/say", { path: NIRANI, message: "How?", talk, from: 0, again: true });
    await again();
    const twice = (await again()).json().talk;
    expect(twice.lines.map((l: { text: string }) => l.text)).toEqual(["How?", "Third answer."]);
    expect(twice.lines[0].others.map((o: { text: string }[]) => o[0]!.text)).toEqual([
      "First answer.",
      "Second answer.",
    ]);
    expect(twice.lines[0].shown).toBe(2);
    // Asked again from the same history: what the character said before is not given to it.
    expect(p.calls.at(-1)!.user).not.toContain("Second answer.");

    // Editing the message replaces what came after it.
    const edited = await t.post("/api/characters/say", {
      path: NIRANI,
      message: "How, truly?",
      talk,
      from: 0,
    });
    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json().talk.lines).toMatchObject([
      { who: "author", text: "How, truly?", edited: true },
      { who: "character", text: "After the edit." },
    ]);
    // Only the last answer can be asked again, and only from a message of the author's.
    expect(
      (await t.post("/api/characters/say", { path: NIRANI, message: "x", talk, from: 1 }))
        .statusCode,
    ).toBe(400);

    // The lines as the person left them: a reply deleted, then put back.
    const removed = await t.put(`/api/characters/talks/${talk}`, {
      lines: [twice.lines[0]],
    });
    expect(removed.statusCode, removed.body).toBe(200);
    expect(removed.json().talk.lines).toHaveLength(1);
    const back = await t.put(`/api/characters/talks/${talk}`, { lines: twice.lines });
    expect(back.json().talk.lines).toHaveLength(2);
  });

  it("suggests what to say next with the Proposing fields model, and nothing when it is off", async () => {
    const p = await startStreaming([
      { answer: { ideas: ['"Who taught you to count?"', "What do you fear?", ""] } },
    ]);
    const approved = await t.post("/api/characters/approve", {
      path: NIRANI,
      traits: [{ kind: "voice", text: "Speaks slowly.", sources: [], quotes: [] }],
      moment: { words: "", year: null },
    });
    expect(approved.statusCode, approved.body).toBe(200);
    const off = await t.post("/api/characters/ideas", { path: NIRANI });
    expect(off.json()).toEqual({ ideas: [] });
    expect(p.calls).toHaveLength(0);
    await t.put("/api/settings/ai", { models: { extraction: "openrouter:quick/model" } });
    const on = await t.post("/api/characters/ideas", { path: NIRANI });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json()).toEqual({ ideas: ["Who taught you to count?", "What do you fear?"] });
    expect(p.calls.at(-1)).toMatchObject({ model: "quick/model" });
    expect(p.calls.at(-1)!.user).toContain("Nothing was said yet.");
  });
});
