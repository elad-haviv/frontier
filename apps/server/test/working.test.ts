import { afterEach, describe, expect, it } from "vitest";
import type { AiWorkEvent } from "@frontier/schema";
import { listen, listOf, namesIn, sameName, valuesOf } from "../src/ai/working.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

describe("reading an answer while it is written", () => {
  it("takes whole strings only, and is not fooled by what is inside them", () => {
    expect(valuesOf('{"proposals":[{"name":"Tide Be', "name")).toEqual([]);
    const json = String.raw`{"proposals":[{"name":"The \"Bell\"","reason":"has \"name\": \"no\""},{"name":"Gate"`;
    expect(valuesOf(json, "name")).toEqual(['The "Bell"', "Gate"]);
  });

  it("reads a list so far, and whether it has ended", () => {
    expect(listOf('{"questions"', "questions")).toBeNull();
    expect(listOf('{"questions": ["Why?", "Wh', "questions")).toEqual({
      items: ["Why?"],
      begun: 2,
      closed: false,
    });
    expect(listOf('{"questions":["A [b]?"]}', "questions")).toEqual({
      items: ["A [b]?"],
      begun: 1,
      closed: true,
    });
  });

  it("finds given entries by whole names, with or without The, the longest first", () => {
    const names = namesIn(["Salt", "Salt Road", "The Great Library", "Ama (city)"]);
    expect(names("On the Salt Road, near Great Library.")).toEqual([
      "Salt Road",
      "The Great Library",
    ]);
    expect(names("Salty words, and salt.")).toEqual([]);
    expect(names("Ama (city) stands.")).toEqual(["Ama (city)"]);
    expect(namesIn([])("Anything")).toEqual([]);
  });

  it("compares names without a leading article", () => {
    expect(sameName("The Great Library")).toBe(sameName("great library"));
    expect(sameName("Theatre")).toBe("theatre");
    expect(sameName("The")).toBe("the");
  });

  it("starts afresh when the call is sent again", () => {
    const told: AiWorkEvent[] = [];
    const seen: string[] = [];
    const on = listen(
      { entries: ["Mira"], of: 1 },
      (e) => told.push(e),
      () => (json) => seen.push(json),
    );
    on({ content: '{"a' });
    on({ again: true });
    on({ content: "{" });
    expect(seen).toEqual(['{"a', "{"]);
    expect(told.map((e) => e.type)).toEqual(["read", "read"]);
  });
});

let t: TestApp | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

const HARBOR = "10 Test/Harbor Town.md";
const NOTES: Record<string, string> = {
  [HARBOR]: "# Harbor Town\n\nShips come from the [[Salt Road]] past the [[Wardens]].\n",
  "10 Test/Salt Road.md": "# Salt Road\n\nA long road to the [[Harbor Town]].\n",
  "10 Test/Wardens.md": "# Wardens\n\nThey keep the lights.\n",
  "20 Elsewhere/The Great Library.md": "# The Great Library\n\nBooks.\n",
};

/** Stands in for OpenRouter, streaming the thinking word by word and the answer in small pieces. */
async function start(thinking: string, answer: object, fail = false) {
  const line = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;
  const fake: typeof fetch = async (input) => {
    if (String(input).endsWith("/models")) return Response.json({ data: [] });
    const text = JSON.stringify(answer);
    const parts = thinking
      .split(/(?<= )/)
      .filter(Boolean)
      .map((reasoning) => line({ choices: [{ delta: { reasoning } }] }));
    if (fail) parts.push(line({ error: { code: 400, message: "No." }, choices: [] }));
    for (let at = 0; at < text.length && !fail; at += 7) {
      parts.push(line({ choices: [{ delta: { content: text.slice(at, at + 7) } }] }));
    }
    parts.push("data: [DONE]\n\n");
    return new Response(parts.join(""), { headers: { "content-type": "text/event-stream" } });
  };
  t = await makeTestApp({}, { fetch: fake, settleMs: 0 });
  await t.login();
  t.keys = { openrouter: "sk-or-test-key-1234" };
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
  await t.put("/api/settings/ai", { models: { conversation: "test/talker" } });
  return t;
}

const eventsOf = (payload: string) =>
  payload
    .split("\n\n")
    .filter((b) => b.startsWith("event: "))
    .map((b) => {
      const [first, second] = b.split("\n");
      return { event: first!.slice(7), data: JSON.parse(second!.slice(6)) };
    });

describe("the work as it happens", () => {
  it("tells what is read, thought about, found and asked, then the answer", async () => {
    const app = await start(
      "Hmm, first. The Salt Road ends here. Do the Wardens know Salt Road? ",
      {
        proposals: [
          { name: "Tide Bell", reason: "It rings.", folder: "" },
          { name: "Great Library", reason: "Exists.", folder: "" },
        ],
        questions: ["Who rings it?", "Why?", "A third?"],
      },
    );
    const res = await app.post("/api/keep-going/whats-missing/stream", { path: HARBOR });
    const events = eventsOf(res.payload);
    expect(events.filter((e) => e.event === "work").map((e) => e.data)).toEqual([
      { type: "read", entries: ["Harbor Town", "Salt Road", "Wardens"], of: 3 },
      { type: "thinking", about: [] },
      { type: "thinking", about: ["Salt Road"] },
      { type: "thinking", about: ["Wardens"] },
      { type: "thinking", about: ["Wardens", "Salt Road"] },
      { type: "found", name: "Tide Bell", exists: false },
      { type: "found", name: "Great Library", exists: true },
      { type: "question", count: 0 },
      { type: "question", count: 1 },
      { type: "question", count: 2 },
    ]);
    const last = events.at(-1)!;
    expect(last.event).toBe("done");
    expect(last.data.proposals.map((p: { name: string }) => p.name)).toEqual(["Tide Bell"]);
    expect(last.data.questions).toEqual(["Who rings it?", "Why?"]);
  });

  it("tells a draft's paragraphs and when it is being checked", async () => {
    const app = await start("", {
      title: "Tide Bell",
      folder: "10 Test",
      paragraphs: ["It rings.", "It is old."],
      notSaid: [],
      conflicts: [],
    });
    const res = await app.post("/api/lore/draft/stream", { said: "The bell of Harbor Town" });
    const events = eventsOf(res.payload);
    const work = events.filter((e) => e.event === "work").map((e) => e.data);
    expect(work[0].type).toBe("read");
    expect(work[0].entries).toContain("Harbor Town");
    expect(work.slice(1)).toEqual([
      { type: "writing", paragraph: 1 },
      { type: "writing", paragraph: 2 },
      { type: "checking" },
    ]);
    expect(events.at(-1)!.data.draft.paragraphs).toEqual(["It rings.", "It is old."]);
  });

  it("ends with the error, and refuses plainly when no model is chosen", async () => {
    const app = await start("Hmm. ", {}, true);
    const res = await app.post("/api/keep-going/whats-missing/stream", { path: HARBOR });
    expect(eventsOf(res.payload).at(-1)!.event).toBe("error");
    await app.put("/api/settings/ai", { models: { conversation: null } });
    const off = await app.post("/api/keep-going/whats-missing/stream", { path: HARBOR });
    expect(off.statusCode).toBe(409);
    expect(off.json().error.code).toBe("ai_off");
  });
});
