import { afterEach, describe, expect, it } from "vitest";
import { AI_KEYS_HEADER, encodeDeviceKeys, type QuestionSessionView } from "@frontier/schema";
import { lifts, withLineCut, withWordsAfter } from "../src/ai/questioning.js";
import { addMember, addPerson, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t?.close());

const YAGON = "04 Inhabitants/Yagon.md";
const SOCIETY = "05 Society/Demonic Society.md";
const DERDAMA = "01 Universe/Derdama.md";
const LOG = "99 Appendices/04 AI Conversations/Session-2026-04-11-Demons.md";
const NOTES: Record<string, string> = {
  "AGENTS.md": "# Rules\n\n- Demons never lie about their own nature.\n",
  [YAGON]: [
    "# Yagon",
    "",
    "Yagon is the Archdemon of **Grief**. He draws grieving souls into his realm to shelter them from harsher fates.",
    "",
    "## War",
    "",
    "Yagon prolongs every war within his reach, because grief feeds him. See [[Demonic Society]] and [[Derdama]].",
    "",
  ].join("\n"),
  [SOCIETY]:
    "# Demonic Society\n\nAn Archdemon of Grief ends wars quickly, since the dead grieve no more.\n\nThe Great Game is how Archdemons compete without open battle. See [[Yagon]].\n",
  [DERDAMA]:
    "# Derdama\n\nDerdama lies beneath Ezob because its Weight is heavier.\n\nNobody alive can say what the Derdaman Sun really is. [[Yagon]] rules a part of it.\n",
  [LOG]:
    "# Session Log: 2026-04-11 - Demons\n\n## Files Created/Updated\n- `05 Society/Demonic Society.md` (New)\n- `Old Folder/Derdama.md` (Updated)\n",
};

const GRIEF = { path: YAGON, quote: "Yagon is the Archdemon of Grief" };
const SHELTER = { path: YAGON, quote: "to shelter them from harsher fates" };
const PROLONGS = { path: YAGON, quote: "Yagon prolongs every war within his reach" };
const ENDS = { path: SOCIETY, quote: "An Archdemon of Grief ends wars quickly" };
const BENEATH = { path: DERDAMA, quote: "Derdama lies beneath Ezob because its Weight is heavier" };
const SUN = { path: DERDAMA, quote: "Nobody alive can say what the Derdaman Sun really is" };

type Candidate = {
  rung: string;
  kind: string;
  question: string;
  path?: string;
  quote?: string;
  path2?: string;
  quote2?: string;
  about?: string;
};
const one = (rung: string, question: string, line: { path: string; quote: string }): Candidate => ({
  rung,
  kind: "one",
  question,
  ...line,
});

/** The questions a good model would write for this world. */
const GOOD: Candidate[] = [
  one("page", "What is Yagon the lord of?", GRIEF),
  one("why", "Why does Yagon take the grieving in?", SHELTER),
  one("scene", "Where would a falling stone come to rest, and why?", BENEATH),
  {
    rung: "two",
    kind: "two",
    question: "A war near Yagon is about to end. What does he do?",
    ...PROLONGS,
    path2: ENDS.path,
    quote2: ENDS.quote,
    about: "One line has him draw wars out, the other has such a demon end them.",
  },
  {
    rung: "call",
    kind: "call",
    question: "What becomes of the sheltered souls if Yagon falls?",
    about: "No entry says what follows his fall.",
  },
  { rung: "call", kind: "mystery", question: "What is the Derdaman Sun?", ...SUN },
];

interface Ask {
  system: string;
  user: string;
}

function model(o: { questions: Candidate[]; reading?: (user: string) => object; fail?: boolean }) {
  const calls: Ask[] = [];
  /** What the model writes from now on. */
  const write = (questions: Candidate[]) => {
    o.questions = questions;
  };
  const fake: typeof fetch = async (input, init) => {
    if (new URL(String(input)).pathname.endsWith("/models")) return Response.json({ data: [] });
    const { messages } = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    const [system, user] = [messages[0]!.content, messages[1]!.content];
    calls.push({ system, user });
    if (o.fail) return Response.json({ error: { message: "Fell over" } }, { status: 400 });
    const answer = system.startsWith("You prepare questions")
      ? {
          questions: o.questions.map((q) => ({
            path: "",
            quote: "",
            path2: "",
            quote2: "",
            about: "",
            ...q,
          })),
        }
      : {
          fits: "matches",
          reading: "You have it as the line does.",
          added: "",
          push: "",
          push_about: "",
          push_path: "",
          push_quote: "",
          ...o.reading?.(user),
        };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
    });
  };
  return { fake, calls, write };
}

async function start(m: ReturnType<typeof model>) {
  t = await makeTestApp({}, { fetch: m.fake, settleMs: 0 });
  await t.login();
  t.keys = { openrouter: "sk-or-test-key-1234" };
  t.repo.pushFromOutside(NOTES, "Import a vault");
  await t.services.sync();
  const res = await t.put("/api/settings/ai", { models: { conversation: "test/talker" } });
  expect(res.statusCode, res.body).toBe(200);
}

const events = (body: string) =>
  [...body.matchAll(/^event: (\w+)\ndata: (.*)$/gm)].map((m) => ({
    type: m[1]!,
    data: JSON.parse(m[2]!),
  }));

const BASE = "/api/lore/questions";

async function ok(url: string, body: object = {}): Promise<QuestionSessionView> {
  const res = await t.post(url, body);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().session;
}

/** Starts a session on Yagon and the entries around it, and prepares it. */
async function session(count = 5, subject: object = { kind: "entry", path: YAGON }) {
  const made = await ok(BASE, { subject, count });
  const res = await t.post(`${BASE}/${made.id}/prepare`, {});
  expect(res.statusCode, res.body).toBe(200);
  const last = events(res.body).at(-1)!;
  expect(last.type, JSON.stringify(last.data)).toBe("done");
  return last.data.session as QuestionSessionView;
}

const current = (s: QuestionSessionView) => s.asked.at(-1)!;

/** Answers the question now asked, taps, and goes on. */
async function answer(
  s: QuestionSessionView,
  o: { text?: string; how?: string; sure?: string; tap: string; ruling?: string },
): Promise<QuestionSessionView> {
  const q = current(s);
  const url = `${BASE}/${s.id}`;
  if (q.kind !== "mystery") {
    await ok(`${url}/answer`, {
      question: q.id,
      text: o.text ?? "An answer",
      how: o.how ?? "typed",
      sure: o.sure ?? "certain",
    });
  }
  await ok(`${url}/tap`, { question: q.id, tap: o.tap, ruling: o.ruling ?? "" });
  return ok(`${url}/next`);
}

describe("being questioned on your own lore", () => {
  it("drops every question whose line is not in the entry word for word, or that gives it away", async () => {
    await start(
      model({
        questions: [
          ...GOOD,
          one("page", "Who feeds on joy?", {
            path: YAGON,
            quote: "Yagon feeds on joy and laughter",
          }),
          one("page", "What is in no entry?", {
            path: "Nowhere.md",
            quote: "a line of four words",
          }),
          // Its own line, lifted into the question.
          one("page", "Is it so that Yagon prolongs every war within his reach?", PROLONGS),
          // Two questions in one.
          one("why", "Who is Yagon? And what does he want?", GRIEF),
          // One line, and a part of it, do not pull against each other.
          {
            rung: "two",
            kind: "two",
            question: "How does Yagon see war?",
            ...PROLONGS,
            path2: YAGON,
            quote2: "prolongs every war within his reach",
          },
          // It recites the entry, though not its own line.
          one(
            "why",
            "Why does he draw grieving souls into his realm to shelter them, of all things?",
            GRIEF,
          ),
          // The appendix is never asked about.
          one("page", "What did the session make?", {
            path: LOG,
            quote: "Session Log: 2026-04-11 - Demons",
          }),
        ],
      }),
    );
    const s = await session(12);
    const kept = await t.services.questions.get((await t.server.people.all())[0]!.id, s.id);
    expect(kept.pool.map((q) => q.text)).toEqual(GOOD.map((q) => q.question));
    // The heading a line is under is found for it.
    expect(kept.pool[3]!.sources[0]).toMatchObject({ path: YAGON, heading: "War", title: "Yagon" });
    expect(kept.entries.map((e) => e.path).sort()).toEqual([DERDAMA, YAGON, SOCIETY].sort());
  });

  it("never shows the entry's side before the answer, nor where it came from before the tap", async () => {
    const m = model({ questions: GOOD });
    await start(m);
    let s = await session();
    // The model that writes the questions is told nothing of where an entry came from.
    expect(m.calls[0]!.user).not.toMatch(/Session Log|via Claude|Import a vault/);
    const q = current(s);
    expect(q).toMatchObject({ text: "What is Yagon the lord of?", rung: "page", revealed: false });
    expect(q.sources).toEqual([]);
    expect(JSON.stringify(s)).not.toContain("Archdemon of Grief");
    // No reading and no tap before the answer.
    expect((await t.post(`${BASE}/${s.id}/tap`, { question: q.id, tap: "had" })).statusCode).toBe(
      400,
    );
    s = await ok(`${BASE}/${s.id}/reading`, { question: q.id });
    expect(current(s).reading).toBeNull();

    s = await ok(`${BASE}/${s.id}/answer`, {
      question: q.id,
      text: "Of grief.",
      how: "typed",
      sure: "certain",
    });
    expect(current(s)).toMatchObject({ revealed: true, origins: [] });
    expect(current(s).sources[0]).toMatchObject(GRIEF);
    s = await ok(`${BASE}/${s.id}/reading`, { question: q.id });
    expect(current(s).reading).toMatchObject({
      text: "You have it as the line does.",
      suggests: "had",
    });
    s = await ok(`${BASE}/${s.id}/tap`, { question: q.id, tap: "had" });
    expect(current(s).origins).toEqual([
      { path: YAGON, facts: [{ kind: "import", at: expect.any(String) }] },
    ]);
  });

  it("steps up a rung after an answer that held, and stays after a soft one", async () => {
    await start(
      model({
        questions: [
          ...GOOD,
          one("page", "How do Archdemons vie with one another?", {
            path: SOCIETY,
            quote: "The Great Game is how Archdemons compete without open battle",
          }),
        ],
      }),
    );
    let s = await session(5);
    const rungs: string[] = [current(s).rung];
    s = await answer(s, { tap: "forgot", sure: "guessing" });
    rungs.push(current(s).rung);
    s = await answer(s, { tap: "had" });
    rungs.push(current(s).rung);
    s = await answer(s, { tap: "had" });
    rungs.push(current(s).rung);
    s = await answer(s, { how: "dontKnow", tap: "notMine" });
    rungs.push(current(s).rung);
    expect(rungs).toEqual(["page", "page", "why", "scene", "two"]);
    s = await answer(s, { tap: "later" });
    expect(s.state).toBe("done");
    // No score: where the footing held and where it gave, and what to do about each line.
    expect(s.notes).toMatchObject({ answered: 5, firm: null, gave: "page" });
    expect(s.notes!.reread.map((i) => i.source!.quote)).toEqual([GRIEF.quote]);
    expect(s.notes!.review.map((i) => i.source!.quote)).toEqual([BENEATH.quote]);
    expect(s.notes!.decide).toHaveLength(1);
    // The session log lists Derdama under the folder it had then: it is found by its name.
    expect(s.notes!.review[0]!.facts).toContainEqual({
      kind: "log",
      how: "updated",
      at: "2026-04-11",
      title: "Demons",
      path: LOG,
    });
  });

  it("two lines of one entry that pull are asked too, and told apart by their order", async () => {
    await start(
      model({
        questions: [
          ...GOOD.slice(0, 3),
          {
            rung: "two",
            kind: "two",
            question: "Is Yagon a shelter or a hunger?",
            ...SHELTER,
            path2: YAGON,
            quote2: PROLONGS.quote,
            about: "One line has him shelter the grieving, the other has him feed on grief.",
          },
        ],
      }),
    );
    let s = await session(5);
    for (let i = 0; i < 3; i++) s = await answer(s, { tap: "had" });
    expect(current(s)).toMatchObject({ kind: "two", rung: "two" });
    s = await answer(s, { text: "A hunger.", tap: "second" });
    expect(s.state).toBe("done");
    expect(s.asked.at(-1)!.sources.map((x) => x.heading)).toEqual(["Yagon", "War"]);
    // Where the one entry came from is told once.
    expect(s.asked.at(-1)!.origins).toHaveLength(1);
    expect(s.notes!.rewrite[0]).toMatchObject({ source: SHELTER, other: PROLONGS });
  });

  it("a question that rests on no line keeps what is open in the entry it is about", async () => {
    const asked = "Who lit the first fire under Ezob?";
    await start(
      model({
        questions: [
          ...GOOD.slice(0, 3),
          // The line is not in the entry, so the question rests on none: the entry is still named.
          {
            rung: "call",
            kind: "mystery",
            question: asked,
            path: DERDAMA,
            quote: "not in it at all",
          },
        ],
      }),
    );
    let s = await session(5);
    expect(s.count).toBe(4);
    for (let i = 0; i < 3; i++) s = await answer(s, { tap: "had" });
    expect(current(s)).toMatchObject({ kind: "mystery", text: asked });
    s = await answer(s, { tap: "openToo" });
    expect(s.state).toBe("done");
    expect(s.notes!.open).toEqual([
      { asked, source: null, home: { path: DERDAMA, title: "Derdama" } },
    ]);
    expect(await t.services.changer.text(DERDAMA)).toContain(`open-on-purpose:\n  - ${asked}`);
    // A line too long to be a line is not quoted either.
    expect(s.asked.every((q) => q.sources.every((x) => x.quote.length <= 400))).toBe(true);
  });

  it("keeps a ruling in the author's words, gives it to the AI, and asks it back next time", async () => {
    const m = model({ questions: GOOD.slice(3) });
    await start(m);
    let s = await session(5);
    expect(current(s)).toMatchObject({ kind: "two", rung: "two" });
    const q = current(s);
    s = await ok(`${BASE}/${s.id}/answer`, {
      question: q.id,
      text: "He feeds the war.",
      how: "typed",
      sure: "fairly",
    });
    expect(current(s).sources.map((x) => x.path)).toEqual([YAGON, SOCIETY]);
    // The reading never suggests a side.
    s = await ok(`${BASE}/${s.id}/reading`, { question: q.id });
    expect(current(s).reading!.suggests).toBeNull();
    s = await ok(`${BASE}/${s.id}/tap`, {
      question: q.id,
      tap: "first",
      ruling: "Grief is his food, so he draws wars out.",
    });
    // The line overruled is where Demonic Society came from: listed as new by an AI session.
    expect(current(s).origins.find((o) => o.path === SOCIETY)!.facts[0]).toMatchObject({
      kind: "log",
      how: "new",
    });
    s = await ok(`${BASE}/${s.id}/next`);
    s = await answer(s, { text: "They scatter into Derdama.", tap: "ruled" });
    s = await answer(s, { tap: "shut" });
    expect(s.state).toBe("done");
    expect(s.notes!.said.map((x) => x.said)).toEqual([
      "Grief is his food, so he draws wars out.",
      "They scatter into Derdama.",
    ]);
    expect(s.notes!.rewrite[0]).toMatchObject({ source: ENDS, other: PROLONGS });
    expect(s.notes!.rewrite[0]!.linked).toEqual([{ path: YAGON, title: "Yagon" }]);
    expect(s.notes!.open).toEqual([
      { asked: "What is the Derdaman Sun?", source: expect.objectContaining(SUN), home: null },
    ]);

    // What is open on purpose is written into the entry, as an unsaved change, and told to the AI.
    expect(await t.services.changer.text(DERDAMA)).toContain(
      "open-on-purpose:\n  - What is the Derdaman Sun?",
    );
    expect(t.services.index.note(DERDAMA)!.text).toBe(NOTES[DERDAMA]);

    // Writing the ruling in puts the author's words after the line's paragraph, and no more.
    const ruling = s.notes!.said[0]!;
    await ok(`${BASE}/${s.id}/write`, { ruling: ruling.id });
    expect(await t.services.changer.text(YAGON)).toContain(
      "See [[Demonic Society]] and [[Derdama]].\n\nGrief is his food, so he draws wars out.\n",
    );
    // The line overruled is replaced by the author's words.
    const item = s.notes!.rewrite[0]!;
    s = await ok(`${BASE}/${s.id}/act`, {
      question: item.question,
      action: "rewrite",
      words: "An Archdemon of Grief draws wars out",
    });
    expect(await t.services.changer.text(SOCIETY)).toContain(
      "An Archdemon of Grief draws wars out, since the dead grieve no more.",
    );
    expect(s.notes!.rewrite[0]!.done).toBe("drafted");

    // The next session is told the rulings, never asks what is kept open, and asks one ruling back.
    const before = m.calls.length;
    m.write(GOOD);
    let next = await session(5);
    const prompt = m.calls[before]!.user;
    expect(prompt).toContain("Ruled: Grief is his food, so he draws wars out.");
    expect(prompt).toContain('Overrules: "An Archdemon of Grief ends wars quickly"');
    expect(prompt).toContain("Never ask these again:\n- What is the Derdaman Sun?");
    expect(current(next)).toMatchObject({
      kind: "back",
      text: "A war near Yagon is about to end. What does he do?",
    });
    next = await ok(`${BASE}/${next.id}/answer`, {
      question: current(next).id,
      text: "He feeds it.",
      how: "typed",
      sure: "certain",
    });
    expect(current(next).back).toMatchObject({
      ruling: "Grief is his food, so he draws wars out.",
    });
    next = await ok(`${BASE}/${next.id}/tap`, { question: current(next).id, tap: "stands" });
    next = await ok(`${BASE}/${next.id}/next`);
    // The mystery was asked again by the model, and dropped.
    expect(JSON.stringify(next)).not.toContain("Derdaman Sun");

    // Ask the lore is given the rulings too.
    const asked = m.calls.length;
    await t.post("/api/lore", { question: "What does Yagon do in a war?" });
    expect(m.calls[asked]!.user).toContain("Ruled: Grief is his food, so he draws wars out.");
  });

  it("a mark lapses when its line changes, and the reading holds only what is there", async () => {
    const m = model({
      questions: GOOD,
      reading: () => ({
        fits: "partly",
        reading: "You name grief. The line calls him its Archdemon.",
        added: "He weeps in the dark",
        push: "If so: why would he end a war?",
        push_about: "He weeps in the dark",
        push_path: SOCIETY,
        push_quote: ENDS.quote,
      }),
    });
    await start(m);
    let s = await session();
    const q = current(s);
    await ok(`${BASE}/${s.id}/answer`, {
      question: q.id,
      text: "Of grief. He weeps in the dark.",
      how: "typed",
      sure: "certain",
    });
    s = await ok(`${BASE}/${s.id}/reading`, { question: q.id });
    // What it added is the author's own words; the line it pushes back with is in the entry named.
    expect(current(s).reading).toMatchObject({
      suggests: null,
      added: "He weeps in the dark",
      push: { text: "If so: why would he end a war?", source: ENDS },
    });
    s = await ok(`${BASE}/${s.id}/added`, { question: q.id, keep: true });
    expect(current(s).addedKept).toBe(true);
    const me = (await t.server.people.all())[0]!.id;
    expect((await t.services.notes.forPath(me, YAGON)).map((n) => n.text)).toEqual([
      "He weeps in the dark\n\nAsked: What is Yagon the lord of?",
    ]);
    await ok(`${BASE}/${s.id}/tap`, { question: q.id, tap: "had" });

    const marks = async () =>
      (await t.get(`${BASE}/marks?path=${encodeURIComponent(YAGON)}`)).json();
    expect((await marks()).marks).toEqual([
      { mark: "mine", quote: GRIEF.quote, at: expect.any(String) },
    ]);
    expect((await t.get(BASE)).json().coverage).toMatchObject({ lines: 1, entries: 1 });
    t.repo.pushFromOutside({
      [YAGON]: NOTES[YAGON]!.replace("Archdemon of **Grief**", "Archdemon of Sorrow"),
    });
    await t.services.sync();
    expect((await marks()).marks).toEqual([]);
    expect((await marks()).asked).not.toBeNull();
  });

  it("a reading that says what is not there is dropped, and a failed one never holds the author up", async () => {
    const m = model({
      questions: GOOD,
      reading: () => ({
        added: "He rules the moon",
        push: "If so: what of this?",
        push_about: "Of grief",
        push_path: SOCIETY,
        push_quote: "a line that is not there at all",
      }),
    });
    await start(m);
    const s = await session();
    const q = current(s);
    await ok(`${BASE}/${s.id}/answer`, {
      question: q.id,
      text: "Of grief.",
      how: "typed",
      sure: "certain",
    });
    const read = await ok(`${BASE}/${s.id}/reading`, { question: q.id });
    expect(current(read).reading).toMatchObject({ added: "", push: null });
  });

  it("a push that is not about the answer is the model's own remark, and is dropped", async () => {
    const m = model({
      questions: GOOD,
      reading: () => ({
        push: "If so: how can both of these entries hold?",
        // Words the answer never said.
        push_about: "He ends every war",
        push_path: SOCIETY,
        push_quote: ENDS.quote,
      }),
    });
    await start(m);
    const s = await session();
    const q = current(s);
    await ok(`${BASE}/${s.id}/answer`, {
      question: q.id,
      text: "Of grief.",
      how: "typed",
      sure: "certain",
    });
    const read = await ok(`${BASE}/${s.id}/reading`, { question: q.id });
    expect(current(read).reading).toMatchObject({
      text: "You have it as the line does.",
      push: null,
    });
  });

  it("with the entries shown at the end, nothing is revealed until every answer is in", async () => {
    await start(model({ questions: GOOD.slice(0, 3) }));
    await t.put("/api/settings/ai", { questioning: { reveal: "end", climb: false } });
    expect((await t.get(BASE)).json().settings).toEqual({
      reveal: "end",
      reading: "each",
      climb: false,
    });
    let s = await session(5);
    for (let i = 0; i < 3; i++) {
      expect(s.asked.every((q) => !q.revealed && q.sources.length === 0)).toBe(true);
      s = await ok(`${BASE}/${s.id}/answer`, {
        question: current(s).id,
        text: "Something.",
        how: "typed",
        sure: "fairly",
      });
    }
    expect(s.asked.map((q) => q.revealed)).toEqual([true, true, true]);
    expect(s.state).toBe("asking");
    s = await ok(`${BASE}/${s.id}/next`);
    expect(s.state).toBe("done");
  });

  it("keeps each person's sessions and marks to themselves, and a reader changes no entry", async () => {
    await start(model({ questions: GOOD }));
    let s = await session();
    s = await answer(s, { tap: "mineRight", text: "He is the lord of sorrow." });
    const project = (await t.server.projects.all())[0]!;
    const reader = await addPerson(t, "Reed Reader", "reader@example.com");
    await addMember(t, project.id, reader.id, "reader");
    const base = `/api/p/${project.slug}/lore/questions`;
    const as = (method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
      t.app.inject({
        method,
        url,
        headers: { cookie: reader.cookie, [AI_KEYS_HEADER]: encodeDeviceKeys(t.keys) },
        ...(payload ? { payload } : {}),
      });
    expect((await as("GET", `${base}/${s.id}`)).statusCode).toBe(404);
    expect((await as("GET", base)).json()).toMatchObject({ sessions: [], coverage: { lines: 0 } });
    expect(
      (await as("GET", `${base}/marks?path=${encodeURIComponent(YAGON)}`)).json().marks,
    ).toEqual([]);

    await as("PUT", "/api/settings/ai", { models: { conversation: "test/talker" } });
    const made = (
      await as("POST", base, { subject: { kind: "entry", path: YAGON }, count: 5 })
    ).json().session;
    expect(made.canChange).toBe(false);
    const own = `${base}/${made.id}`;
    const ready = events((await as("POST", `${own}/prepare`, {})).body).at(-1)!.data.session;
    const q = ready.asked[0];
    await as("POST", `${own}/answer`, {
      question: q.id,
      text: "Sorrow.",
      how: "typed",
      sure: "certain",
    });
    await as("POST", `${own}/tap`, { question: q.id, tap: "mineRight" });
    const act = await as("POST", `${own}/act`, {
      question: q.id,
      action: "rewrite",
      words: "Yagon is the lord of sorrow",
    });
    expect(act.statusCode).toBe(403);
    // What a reader keeps open is kept for them, and is not written into the entry.
    expect((await as("POST", `${own}/tap`, { question: q.id, tap: "open" })).statusCode).toBe(200);
    expect(await t.services.changer.text(YAGON)).toBe(NOTES[YAGON]);
  });

  it("says so when there is too little to ask about, or the model writes nothing that holds", async () => {
    await start(
      model({
        questions: [
          one("page", "What is false?", { path: YAGON, quote: "nothing of this is there" }),
        ],
      }),
    );
    t.repo.pushFromOutside({ "Stub.md": "# Stub\n\nShort.\n" });
    await t.services.sync();
    const stub = await ok(BASE, { subject: { kind: "entry", path: "Stub.md" }, count: 5 });
    const little = events((await t.post(`${BASE}/${stub.id}/prepare`, {})).body).at(-1)!;
    expect(little).toMatchObject({ type: "error", data: { code: "invalid" } });
    expect(little.data.message).toContain("too little here to ask about");
    const made = await ok(BASE, { subject: { kind: "entry", path: YAGON }, count: 5 });
    const none = events((await t.post(`${BASE}/${made.id}/prepare`, {})).body).at(-1)!;
    expect(none).toMatchObject({ type: "error", data: { code: "ai_bad_answer" } });
    expect(
      (await t.post(BASE, { subject: { kind: "working" }, count: 5 })).json().error.message,
    ).toContain("Nothing is pinned");
    expect(
      (await t.post(BASE, { subject: { kind: "entry", path: YAGON }, count: 7 })).statusCode,
    ).toBe(400);
  });

  it("where it is riskiest puts what an AI session made, and nobody saved since, first", async () => {
    await start(model({ questions: GOOD }));
    const made = await ok(BASE, { subject: { kind: "riskiest" }, count: 5 });
    expect(made.title).toBe("Where it’s riskiest");
    const s = events((await t.post(`${BASE}/${made.id}/prepare`, {})).body).at(-1)!.data.session;
    const me = (await t.server.people.all())[0]!.id;
    const kept = await t.services.questions.get(me, s.id);
    // Made by an AI session first; then what most leans on, of the ones nobody has saved since.
    expect(kept.entries.map((e) => e.path)).toEqual([SOCIETY, YAGON, DERDAMA]);
  });
});

describe("the words of a line", () => {
  it("knows a question that lifts its line", () => {
    expect(
      lifts(
        "Is it so that Yagon prolongs every war within reach?",
        "Yagon prolongs every war within his reach",
      ),
    ).toBe(true);
    // A name is not a lifted phrase: a question has to be able to say what it asks about.
    expect(
      lifts(
        "Has she ever been to the Lantern College in Varn?",
        "Marrant studied six years at the Lantern College in Varn, across the Sound",
      ),
    ).toBe(false);
    expect(
      lifts(
        "Who chooses the Warden of the Deep Hour?",
        "The order is led by the Warden of the Deep Hour, at present Ilse Marrant.",
      ),
    ).toBe(false);
    expect(
      lifts(
        "Why does she say a warden who cannot hear the bells is no warden?",
        "she says a warden who cannot hear the bells is no warden",
        7,
      ),
    ).toBe(true);
    expect(lifts("What does Yagon do to a war?", "Yagon prolongs every war within his reach")).toBe(
      false,
    );
  });

  it("cuts a line and leaves no gap, and writes after the paragraph", () => {
    expect(
      withLineCut("A first line. The second line goes. A third.\n", "The second line goes"),
    ).toBe("A first line. A third.\n");
    expect(withLineCut("# T\n\nOnly this line here.\n\nNext.\n", "Only this line here.")).toBe(
      "# T\n\nNext.\n",
    );
    expect(withWordsAfter("One. Two.\n\nThree.\n", "Two", "My ruling.")).toBe(
      "One. Two.\n\nMy ruling.\n\nThree.\n",
    );
    expect(withWordsAfter("One.\n", null, "My ruling.")).toBe("One.\n\nMy ruling.\n");
  });
});
