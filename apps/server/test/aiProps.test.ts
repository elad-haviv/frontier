import { afterEach, describe, expect, it } from "vitest";
import {
  EntryResponse,
  InboxResponse,
  type TypeProp,
  type TypesFile,
  TypeUnreadResponse,
} from "@frontier/schema";
import {
  checkProps,
  datesIn,
  nearestChoice,
  numbersIn,
  type ReadProp,
  sameChoice,
} from "../src/ai/propProposals.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

// Stage 38: the AI proposes values for a type's properties from an entry's text.

let t: TestApp | null = null;
afterEach(() => t?.close());

const SECRETS = { SECRETS_KEY: Buffer.alloc(32, 3).toString("base64") };
const MODEL = "test/model";
const WREN = "02 People/Wren Vane.md";
const CORIN = "02 People/Corin Vane.md";
const ILSA = "02 People/Ilsa Varn.md";
const KEEP = "01 Places/Varn Keep.md";
const WREN_BODY =
  "# Wren Vane\n\nWren was Lady of the Marches and heir of House Varn. " +
  "She rose to the rank of Marshal at thirty-two. Her mother was Ilsa Thorne, and her father " +
  "was Corin Vane. She was crowned on 3 March 1204. She never swore the oath.\n";
const NOTES: Record<string, string> = {
  [WREN]: `---\ntype: person\n---\n${WREN_BODY}`,
  [CORIN]:
    "---\ntype: person\ntitle: Lord of Vane\n---\n# Corin Vane\n\nCorin, Lord of the Tides, kept the Keep.\n",
  [ILSA]: "---\ntype: person\n---\n# Ilsa Varn\n\nA weaver.\n",
  [KEEP]: "---\ntype: place\n---\n# Varn Keep\n\nA keep.\n",
};

const PROPS: TypeProp[] = [
  { key: "title", kind: "text" },
  { key: "rank", kind: "choice", options: ["Captain", "Field Marshal", "Steward"] },
  { key: "age", kind: "number" },
  { key: "mother", kind: "link", to: "person" },
  { key: "father", kind: "link", to: "person" },
  { key: "crowned", kind: "date" },
  { key: "sworn", kind: "checkbox" },
  { key: "realm", kind: "text", value: "The Marches" },
  { key: "seat", kind: "map" },
];

const prop = (key: string, value: string, quote: string, words: string, stated = true) => ({
  key,
  value,
  quote,
  words,
  stated,
});
const S1 = "Wren was Lady of the Marches and heir of House Varn.";
const S2 = "She rose to the rank of Marshal at thirty-two.";
const S3 = "Her mother was Ilsa Thorne, and her father was Corin Vane.";

/** What the stand-in model answers, by entry. */
const ANSWERS: Record<string, object> = {
  "Wren Vane": {
    type: null,
    time: [],
    relations: [
      {
        what: "parent",
        who: "Ilsa Thorne",
        with: null,
        how: null,
        when: null,
        quote: S3,
        words: "Her mother was Ilsa Thorne",
        stated: true,
      },
    ],
    props: [
      prop("title", "Lady of the Marches", S1, "Lady of the Marches"),
      prop("rank", "Marshal", S2, "the rank of Marshal"),
      prop("age", "32", S2, "at thirty-two"),
      prop("mother", "Ilsa Thorne", S3, "Her mother was Ilsa Thorne"),
      prop("father", "Corin Vane", S3, "her father was Corin Vane"),
      prop("crowned", "1204-03-03", "She was crowned on 3 March 1204.", "crowned on 3 March 1204"),
      prop("sworn", "no", "She never swore the oath.", "never swore the oath"),
      // A value the type gives is never asked, and a map is never read.
      prop("realm", "the Marches", S1, "of the Marches"),
    ],
  },
};

let asked: string[] = [];

function provider() {
  const fake: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/key")) return Response.json({ data: { label: "test" } });
    if (path.endsWith("/models")) {
      return Response.json({
        data: [
          {
            id: MODEL,
            name: "Test model",
            pricing: { prompt: "0.000001", completion: "0.000002" },
            supported_parameters: ["structured_outputs"],
          },
        ],
      });
    }
    const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    const user = body.messages.at(-1)!.content;
    asked.push(body.messages[0]!.content);
    const name = /^Entry: (.*)$/m.exec(user)?.[1] ?? "";
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify(ANSWERS[name] ?? { type: null, time: [], relations: [] }),
          },
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
    });
  };
  return fake;
}

const app = () => t!;

async function setTypes(props: TypeProp[]) {
  const res = await app().get("/api/library-files/types");
  const { file, revision } = res.json() as { file: TypesFile; revision: number };
  const has = (n: string) => file.types.some((x) => x.name === n);
  const next: TypesFile = {
    ...file,
    types: [
      ...file.types.filter((x) => x.name !== "person"),
      { name: "person", props, dates: [] },
      ...(has("place") ? [] : [{ name: "place", props: [], dates: [] }]),
    ],
  };
  const put = await app().put("/api/library-files/types", { file: next, revision });
  expect(put.statusCode, put.body).toBe(200);
}

async function start() {
  asked = [];
  t = await makeTestApp(SECRETS, { fetch: provider(), settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
  const res = await t.put("/api/settings/ai", { models: { extraction: MODEL } });
  expect(res.statusCode, res.body).toBe(200);
  t.keys = { openrouter: "sk-or-test-key-1234" };
  await setTypes(PROPS);
}
const propose = async (path: string) => {
  const res = await app().post("/api/proposals/fields", { path });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { made: number; props: number };
};
const inbox = async () => InboxResponse.parse((await app().get("/api/inbox")).json()).proposals;
const entry = async (path: string) =>
  EntryResponse.parse((await app().get(`/api/entries?path=${encodeURIComponent(path)}`)).json());
const propsOf = async (path: string) =>
  (await inbox())
    .find((p) => p.path === path)!
    .operations.map((o) => o.operation)
    .filter((o) => o.op === "set_prop");

describe("properties read from the text", () => {
  it("asks only for what has no value, and keeps only what the words state", async () => {
    await start();
    const made = await propose(WREN);
    expect(made.props).toBe(7);
    expect((await propose(ILSA)).props).toBeUndefined();
    // The prompt lists the properties with their kinds, not the type's own value nor a map.
    const prompt = asked.at(-1)!;
    expect(prompt).toContain('- property "rank": one of Captain, Field Marshal, Steward');
    expect(prompt).toContain('- property "mother": a link to an entry (a person)');
    expect(prompt).not.toContain('property "realm"');
    expect(prompt).not.toContain('property "seat"');

    const ops = await propsOf(WREN);
    const by = Object.fromEntries(ops.map((o) => [o.op === "set_prop" ? o.key : "", o]));
    expect(by.title).toMatchObject({ value: "Lady of the Marches", stated: true });
    expect(by.rank).toMatchObject({ value: "Field Marshal", notChoice: "Marshal" });
    expect(by.age).toMatchObject({ value: 32 });
    expect(by.mother).toMatchObject({
      value: "Ilsa Thorne",
      linkPath: null,
      match: "none",
      maybe: ILSA,
      alsoRelation: true,
    });
    expect(by.father).toMatchObject({ value: "Corin Vane", linkPath: CORIN, match: "title" });
    expect(by.crowned).toMatchObject({ value: "1204-03-03" });
    expect(by.sworn).toMatchObject({ value: false });
    expect(by.realm).toBeUndefined();

    // The entry carries them, with the proposal to decide them by.
    const e = await entry(WREN);
    expect(e.fields.proposalId).toBeTruthy();
    expect(e.fields.proposed.filter((o) => o.op === "set_prop")).toHaveLength(7);
  });

  it("never asks for a value the entry sets, and a new property asks again", async () => {
    await start();
    await propose(CORIN);
    expect(asked.at(-1)).not.toContain('property "title"');
    const calls = asked.length;
    // The answer is kept: asking again costs nothing.
    await propose(CORIN);
    expect(asked.length).toBe(calls);
    // A property added to the type is in the cache key, so the next reading asks for it.
    await setTypes([...PROPS, { key: "house", kind: "text" }]);
    await propose(CORIN);
    expect(asked.length).toBe(calls + 1);
    expect(asked.at(-1)).toContain('property "house"');
  });

  it("accepts into the draft, with a choice only from the list, and Undo takes it back", async () => {
    await start();
    await propose(WREN);
    const [p] = await inbox();
    const ops = await propsOf(WREN);
    const id = (key: string) => ops.find((o) => o.op === "set_prop" && o.key === key)!.id;
    // "Marshal" is not a choice: it cannot be written as it is.
    const bad = await app().post(`/api/proposals/${p!.id}/props`, {
      accept: [{ op: id("rank"), value: "Marshal" }],
    });
    expect(bad.statusCode).toBe(400);
    const res = await app().post(`/api/proposals/${p!.id}/props`, {
      accept: [{ op: id("title") }, { op: id("father") }, { op: id("age") }, { op: id("rank") }],
    });
    expect(res.statusCode, res.body).toBe(200);
    const text = (await entry(WREN)).text;
    expect(text).toContain("title: Lady of the Marches");
    expect(text).toContain('father: "[[Corin Vane]]"');
    expect(text).toContain("age: 32");
    expect(text).toContain("rank: Field Marshal");
    expect((await propsOf(WREN)).map((o) => o.op === "set_prop" && o.key)).not.toContain("title");

    const undo = await app().post("/api/proposals/undo", {});
    expect(undo.json()).toEqual({ undone: true });
    expect((await entry(WREN)).text).not.toContain("title:");
    expect(await propsOf(WREN)).toHaveLength(7);
  });

  it("a link with no entry is written as the name; marked decided when written in the editor", async () => {
    await start();
    await propose(WREN);
    const [p] = await inbox();
    const mother = (await propsOf(WREN)).find((o) => o.op === "set_prop" && o.key === "mother")!;
    await app().post(`/api/proposals/${p!.id}/props`, { accept: [{ op: mother.id }] });
    expect((await entry(WREN)).text).toContain('mother: "[[Ilsa Thorne]]"');
    // The browser wrote the title itself: the proposal is only marked decided.
    const title = (await propsOf(WREN)).find((o) => o.op === "set_prop" && o.key === "title")!;
    const before = (await entry(WREN)).text;
    const res = await app().post(`/api/proposals/${p!.id}/props`, {
      accept: [{ op: title.id }],
      written: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await entry(WREN)).text).toBe(before);
    expect((await propsOf(WREN)).some((o) => o.op === "set_prop" && o.key === "title")).toBe(false);
    // Undo brings the proposal back and leaves the text to the browser.
    await app().post("/api/proposals/undo", {});
    expect((await propsOf(WREN)).some((o) => o.op === "set_prop" && o.key === "title")).toBe(true);
  });

  it("a value set later is never overwritten, and a rejection holds while the sentence does", async () => {
    await start();
    await propose(WREN);
    const [p] = await inbox();
    const age = (await propsOf(WREN)).find((o) => o.op === "set_prop" && o.key === "age")!;
    const rej = await app().post(`/api/proposals/${p!.id}/operations/${age.id}`, {
      decision: "reject",
    });
    expect(rej.statusCode, rej.body).toBe(200);
    // The author sets the title himself: the proposal no longer applies, and cannot be accepted.
    const draft = await app().put("/api/drafts", {
      id: "wrendraft001",
      path: WREN,
      kind: "edit",
      text: `---\ntype: person\ntitle: The Grey Lady\n---\n${WREN_BODY}`,
      revision: 0,
      baseBlob: (await entry(WREN)).blob,
    });
    expect(draft.statusCode, draft.body).toBe(200);
    const shown = (await inbox())[0]!.operations.find(
      (o) => o.operation.op === "set_prop" && o.operation.key === "title",
    )!;
    expect(shown.applies).toBe(false);
    const res = await app().post(`/api/proposals/${p!.id}/props`, {
      accept: [{ op: shown.operation.id }],
    });
    expect(res.statusCode).toBe(403);
    expect((await entry(WREN)).text).toContain("title: The Grey Lady");
    // Read again (the answer is cached): the age stays rejected.
    await propose(WREN);
    expect((await propsOf(WREN)).some((o) => o.op === "set_prop" && o.key === "age")).toBe(false);
  });

  it("counts the entries of a type not read for its properties", async () => {
    await start();
    const first = TypeUnreadResponse.parse((await app().get("/api/types/person/unread")).json());
    expect(first.entries).toBe(3);
    expect(first.asked).toEqual(["title", "rank", "age", "mother", "father", "crowned", "sworn"]);
    expect(first.paths.sort()).toEqual([CORIN, ILSA, WREN].sort());
    await propose(WREN);
    const after = TypeUnreadResponse.parse((await app().get("/api/types/person/unread")).json());
    expect(after.paths.sort()).toEqual([CORIN, ILSA].sort());
    // Corin has a title of his own: he was never read for it, and never needs to be.
    expect(after.missing.find((m) => m.key === "title")!.entries).toBe(1);
    expect((await app().get("/api/types/nothing/unread")).statusCode).toBe(404);
  });
});

describe("checking a property value", () => {
  const BODY = WREN_BODY;
  const check = (read: ReadProp[], asked: TypeProp[] = PROPS, relationNames: string[] = []) =>
    checkProps({
      path: WREN,
      body: BODY,
      read,
      asked,
      entries: [
        { path: CORIN, title: "Corin Vane", aliases: ["Corin"], type: "person" },
        { path: ILSA, title: "Ilsa Varn", aliases: [], type: "person" },
        { path: KEEP, title: "Varn Keep", aliases: [], type: "place" },
        { path: "03 Ships/Corin Vane.md", title: "Corin Vane", aliases: [], type: "ship" },
      ],
      relationNames,
    });

  it("needs the sentence in the entry and the words in the sentence", () => {
    expect(check([prop("title", "Lady of the Marches", "Wren was a lady.", "a lady")])).toEqual([]);
    expect(check([prop("title", "Lady of the Marches", S1, "Lady of the Isles")])).toEqual([]);
    // The value must be in the words.
    expect(check([prop("title", "Queen", S1, "Lady of the Marches")])).toEqual([]);
    expect(check([prop("title", "Lady of the Marches", S1, "Lady of the Marches")])).toHaveLength(
      1,
    );
  });

  it("keeps a choice from the list, plurals and letter case aside, else offers the nearest", () => {
    const rank = PROPS[1]!;
    const words = "the rank of Marshal";
    expect(check([prop("rank", "marshals", S2, words)], [rank])).toEqual([
      expect.objectContaining({ value: "Field Marshal", notChoice: "marshals" }),
    ]);
    const s = { ...rank, options: ["Marshal", "Steward"] };
    expect(check([prop("rank", "marshals", S2, words)], [s])[0]).toMatchObject({
      value: "Marshal",
    });
    expect(check([prop("rank", "marshal", S2, words)], [s])[0]!.notChoice).toBeUndefined();
    expect(sameChoice("Stewards", "steward")).toBe(true);
    expect(sameChoice("Duchies", "duchy")).toBe(true);
    expect(nearestChoice("Stuart", ["Captain", "Steward"])).toBe("Steward");
    expect(nearestChoice("Marshal", [])).toBeNull();
    // A choice with no list at all is still news, with nothing to accept instead.
    expect(
      check([prop("rank", "Marshal", S2, words)], [{ key: "rank", kind: "choice" }])[0],
    ).toMatchObject({ value: "", notChoice: "Marshal" });
  });

  it("keeps a number only when the words write it, in digits or words", () => {
    expect(numbersIn("at thirty-two, with 1,200 men")).toEqual([1200, 32]);
    expect(numbersIn("two hundred and five")).toEqual([205]);
    expect(numbersIn("three thousand four hundred")).toEqual([3400]);
    expect(check([prop("age", "32", S2, "at thirty-two")])[0]).toMatchObject({ value: 32 });
    expect(check([prop("age", "thirty-two", S2, "at thirty-two")])[0]).toMatchObject({
      value: 32,
    });
    expect(check([prop("age", "33", S2, "at thirty-two")])).toEqual([]);
    expect(check([prop("age", "old", S2, "at thirty-two")])).toEqual([]);
  });

  it("keeps a checkbox only when the words say yes or no", () => {
    const q = "She never swore the oath.";
    expect(check([prop("sworn", "no", q, "never swore the oath")])[0]).toMatchObject({
      value: false,
    });
    expect(check([prop("sworn", "yes", q, "never swore the oath")])).toEqual([]);
    expect(check([prop("sworn", "maybe", q, "never swore the oath")])).toEqual([]);
    expect(check([prop("sworn", "yes", q, "swore the oath")])[0]).toMatchObject({ value: true });
  });

  it("keeps a date only when the text writes that day, month and year", () => {
    const q = "She was crowned on 3 March 1204.";
    expect(datesIn("on 3rd of March, 1204 and May 9, 87")).toEqual(["1204-03-03", "0087-05-09"]);
    expect(check([prop("crowned", "1204-03-03", q, "crowned on 3 March 1204")])).toHaveLength(1);
    expect(check([prop("crowned", "1204-03-04", q, "crowned on 3 March 1204")])).toEqual([]);
    expect(check([prop("crowned", "1204-13-03", q, "crowned on 3 March 1204")])).toEqual([]);
    expect(check([prop("crowned", "the third winter", q, "crowned on 3 March 1204")])).toEqual([]);
  });

  it("matches a link by title, entries of its type first, then other names, else the closest", () => {
    const father = (name: string, words: string) => check([prop("father", name, S3, words)])[0];
    expect(father("Corin Vane", "her father was Corin Vane")).toMatchObject({
      linkPath: CORIN,
      match: "title",
    });
    expect(
      check([prop("mother", "Ilsa Thorne", S3, "Her mother was Ilsa Thorne")], PROPS, [
        "[[Ilsa Thorne]]",
      ])[0],
    ).toMatchObject({ linkPath: null, match: "none", maybe: ILSA, alsoRelation: true });
    // The name must be in the words.
    expect(father("Corin Vane", "her father was")).toBeUndefined();
    // One value per property, the first.
    expect(
      check([
        prop("father", "Corin Vane", S3, "her father was Corin Vane"),
        prop("father", "Ilsa Thorne", S3, "Her mother was Ilsa Thorne"),
      ]),
    ).toHaveLength(1);
  });
});
