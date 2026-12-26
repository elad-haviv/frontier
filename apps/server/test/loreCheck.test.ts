import { afterEach, describe, expect, it } from "vitest";
import { AI_KEYS_HEADER, encodeDeviceKeys } from "@frontier/schema";
import { addMember, addPerson, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t?.close());

const NIRANI = "04 Inhabitants/Nirani.md";
const CALENDAR = "01 Universe/Calendar.md";
const YAGON = "04 Inhabitants/Yagon.md";
const NOTES: Record<string, string> = {
  "AGENTS.md": "# Rules\n\n- The Nirani have no light traditions and no observatories.\n",
  [NIRANI]: "# Nirani\n\nThe Nirani live under the sea.\n",
  [CALENDAR]:
    "---\nid: cal00001\nmonths: 11\n---\nThe year has eleven months, each lasting exactly 30 days.\n",
  [YAGON]: "# Yagon\n\nYagon lives by the [[Calendar]] and **never** smiles at grief.\n",
};

interface Ask {
  system: string;
  user: string;
}
type Results = Record<string, unknown>[];

/** A model that lists the statements given, compares as told, and looks again as told. */
function model(o: {
  statements: (passage: string) => string[];
  compare: (user: string, claims: string[]) => Results;
  again?: (user: string) => { n: number; holds: string }[];
  fail?: (user: string) => boolean;
}) {
  const calls: Ask[] = [];
  const fake: typeof fetch = async (input, init) => {
    if (new URL(String(input)).pathname.endsWith("/models")) return Response.json({ data: [] });
    const { messages } = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    const [system, user] = [messages[0]!.content, messages[1]!.content];
    calls.push({ system, user });
    if (o.fail?.(user)) return Response.json({ error: { message: "Fell over" } }, { status: 400 });
    const passage = /=== Passage to check\n([\s\S]*?)\n=== End of passage/.exec(user)![1]!;
    let answer: object;
    if (system.startsWith("You prepare")) {
      answer = {
        statements: o
          .statements(passage)
          .filter((w) => passage.replace(/[[\]*]/g, "").includes(w))
          .map((words) => ({ words, claim: words, about: `${words} calendar` })),
      };
    } else if (system.startsWith("You check")) {
      const claims = [...user.matchAll(/^\d+\. "(.*?)":/gm)].map((m) => m[1]!);
      answer = {
        results: o.compare(user, claims).map((r) => ({
          comment: "Said otherwise.",
          path: "",
          quote: "",
          suggestion: "",
          name: "",
          ...r,
        })),
      };
    } else answer = { results: o.again?.(user) ?? [] };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
    });
  };
  return { fake, calls };
}

async function start(m: ReturnType<typeof model>) {
  t = await makeTestApp({}, { fetch: m.fake, settleMs: 0 });
  await t.login();
  t.keys = { openrouter: "sk-or-test-key-1234" };
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
  const res = await t.put("/api/settings/ai", { models: { conversation: "test/talker" } });
  expect(res.statusCode, res.body).toBe(200);
}

const patch = (url: string, payload: object) =>
  t.app.inject({ method: "PATCH", url, headers: t.base(), payload });

const events = (body: string) =>
  [...body.matchAll(/^event: (\w+)\ndata: (.*)$/gm)].map((m) => ({
    type: m[1]!,
    data: JSON.parse(m[2]!),
  }));

async function check(body: object, run: object = {}) {
  const made = await t.post("/api/lore/checks", body);
  expect(made.statusCode, made.body).toBe(200);
  const id = made.json().check.id as string;
  const res = await t.post(`/api/lore/checks/${id}/run`, run);
  expect(res.statusCode, res.body).toBe(200);
  const all = events(res.body);
  return { id, last: all.at(-1)!, all };
}

const DAY = "the thirty-first of Tevet";
const MONTH = { path: CALENDAR, quote: "each lasting exactly 30 days" };

describe("checking a text against the lore", () => {
  it("shows only what rests on a quote found word for word, and looks at each contradiction twice", async () => {
    const said = [
      DAY,
      "Yagon smiled",
      "lit by lanterns",
      "Old Teshet",
      "eleven months",
      "a red sky",
    ];
    const m = model({
      statements: () => said,
      compare: () => [
        { n: 1, verdict: "contradicts", ...MONTH, suggestion: "the thirtieth of Tevet" },
        { n: 2, verdict: "contradicts", path: YAGON, quote: "never smiles at grief" },
        {
          n: 3,
          verdict: "contradicts",
          path: "AGENTS.md",
          quote: "Nirani have no light traditions",
        },
        { n: 4, verdict: "new", name: "Teshet" },
        { n: 5, verdict: "agrees", path: CALENDAR, quote: "months: 11 The year has eleven months" },
        { n: 6, verdict: "contradicts", path: CALENDAR, quote: "the sky is always green there" },
      ],
      again: () => [{ n: 2, holds: "maybe" }],
    });
    await start(m);
    const { last } = await check({
      text: `On ${DAY}, Yagon smiled. The Nirani hall was lit by lanterns. Old Teshet counted the eleven months under a red sky.`,
    });
    expect(last.type).toBe("done");
    const { check: c } = last.data;
    expect(c.findings.map((f: { kind: string; anchor: string }) => [f.kind, f.anchor])).toEqual([
      ["contradiction", DAY],
      ["maybe", "Yagon smiled"],
      ["rule", "lit by lanterns"],
      ["new", "Old Teshet"],
      ["agrees", "eleven months"],
    ]);
    expect(c.findings[0].source.title).toBe("Calendar");
    expect(c.rest).toBe(0);
    expect(c.statements).toBe(6);
    // The rules of the world and an entry's properties are given; its id is not.
    const compare = m.calls[1]!.user;
    expect(compare).toContain("The rules of this world");
    expect(compare).toContain("months: 11");
    expect(compare).not.toContain("cal00001");
  });

  it("drops a contradiction the second look does not uphold", async () => {
    await start(
      model({
        statements: () => [DAY],
        compare: () => [{ n: 1, verdict: "contradicts", ...MONTH }],
        again: () => [{ n: 1, holds: "no" }],
      }),
    );
    const { last } = await check({ text: `It was ${DAY}.` });
    expect(last.data.check.findings).toEqual([]);
  });

  it("reads a long text to its end, and goes on where it stopped", async () => {
    let broken = true;
    const m = model({
      statements: () => [DAY],
      compare: () => [{ n: 1, verdict: "contradicts", ...MONTH }],
      fail: (user) => broken && user.includes(`Part 9.`),
    });
    await start(m);
    const filler = "Nothing much happened that day and nobody spoke of it. ".repeat(40);
    const text = Array.from({ length: 10 }, (_, i) => `Part ${i}. ${filler}`).join("\n\n");
    const { id, last } = await check({ text: `${text} It was ${DAY}.` });
    expect(last.type).toBe("error");
    const kept = (await t.get(`/api/lore/checks/${id}`)).json().check;
    expect(kept.rest).toBeGreaterThan(0);
    expect(kept.rest).toBeLessThan(kept.passages);
    broken = false;
    const done = events((await t.post(`/api/lore/checks/${id}/run`, {})).body).at(-1)!;
    expect(done.type).toBe("done");
    expect(done.data.check.rest).toBe(0);
    expect(done.data.check.findings).toHaveLength(1);
    expect(done.data.check.findings[0].at).toBe(done.data.check.text.indexOf(DAY));
  });

  it("puts wording in, takes it back, and stays quiet about what is intended", async () => {
    await start(
      model({
        statements: () => [DAY],
        compare: () => [
          { n: 1, verdict: "contradicts", ...MONTH, suggestion: "the thirtieth of Tevet" },
        ],
      }),
    );
    const { id, last } = await check({ text: `It was ${DAY}.` });
    const url = `/api/lore/checks/${id}/findings/${last.data.check.findings[0].id}`;
    expect((await patch(url, { state: "fixed" })).json().check.text).toBe(
      "It was the thirtieth of Tevet.",
    );
    expect((await patch(url, { state: "open" })).json().check.text).toBe(`It was ${DAY}.`);
    await patch(url, { state: "intended" });
    const again = events((await t.post(`/api/lore/checks/${id}/run`, { again: true })).body);
    expect(again.at(-1)!.data.check.findings.map((f: { state: string }) => f.state)).toEqual([
      "intended",
    ]);
    const list = (await t.get("/api/lore/checks")).json();
    expect(list.checks).toMatchObject([{ id, open: 0, clashes: 1, left: 0 }]);
    await t.del(`/api/lore/checks/${id}`);
    expect((await t.get(`/api/lore/checks/${id}`)).statusCode).toBe(404);
  });

  it("checks an entry against the others, never itself, and changes only its draft", async () => {
    const m = model({
      statements: () => ["Yagon lives by the Calendar and never"],
      compare: () => [
        { n: 1, verdict: "contradicts", ...MONTH, suggestion: "Yagon keeps no calendar and never" },
      ],
    });
    await start(m);
    const { id, last } = await check({ path: YAGON });
    expect(m.calls[1]!.user).not.toContain(`=== Entry: ${YAGON}`);
    const f = last.data.check.findings[0];
    expect(f.anchor).toBe("Yagon lives by the [[Calendar]] and **never**");
    const res = await patch(`/api/lore/checks/${id}/findings/${f.id}`, { state: "fixed" });
    expect(res.statusCode, res.body).toBe(200);
    expect(await t.services.changer.text(YAGON)).toBe(
      "# Yagon\n\nYagon keeps no calendar and never smiles at grief.\n",
    );
    expect(t.services.index.note(YAGON)!.text).toBe(NOTES[YAGON]);
  });

  it("keeps each person's checks to themselves, and lets a reader check but not change an entry", async () => {
    await start(
      model({
        statements: () => ["Yagon lives by"],
        compare: () => [{ n: 1, verdict: "contradicts", ...MONTH, suggestion: "Yagon ignores" }],
      }),
    );
    const { id } = await check({ text: "Yagon lives by nothing." });
    const project = (await t.server.projects.all())[0]!;
    const reader = await addPerson(t, "Reed Reader", "reader@example.com");
    await addMember(t, project.id, reader.id, "reader");
    const base = `/api/p/${project.slug}/lore/checks`;
    const as = (method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: object) =>
      t.app.inject({
        method,
        url,
        headers: { cookie: reader.cookie, [AI_KEYS_HEADER]: encodeDeviceKeys(t.keys) },
        ...(payload ? { payload } : {}),
      });
    expect((await as("GET", `${base}/${id}`)).statusCode).toBe(404);
    expect((await as("GET", base)).json().checks).toEqual([]);

    await as("PUT", "/api/settings/ai", { models: { conversation: "test/talker" } });
    const made = (await as("POST", base, { path: YAGON })).json();
    expect(made.mayFix).toBe(false);
    const own = `${base}/${made.check.id}`;
    const done = events((await as("POST", `${own}/run`, {})).body).at(-1)!;
    const fix = await as("PATCH", `${own}/findings/${done.data.check.findings[0].id}`, {
      state: "fixed",
    });
    expect(fix.statusCode).toBe(403);
    expect((await as("GET", own)).json().check.findings[0].state).toBe("open");
  });

  it("refuses an empty text and one that is too long", async () => {
    await start(model({ statements: () => [], compare: () => [] }));
    expect((await t.post("/api/lore/checks", { text: " \n " })).statusCode).toBe(400);
    const long = await t.post("/api/lore/checks", { text: "word ".repeat(20_000) });
    expect(long.statusCode).toBe(400);
    expect(long.json().error.message).toContain("a chapter at a time");
  });
});
