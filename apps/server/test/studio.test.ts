/**
 * Stage 81: Studio. Works kept beside the library (never in it), parts in order, the entries a
 * part names found by name and pinned to a version, "changed since", bringing writing in from the
 * appendices, the ledger and its rulings, a continuity read, and "Appears in".
 */
import { afterEach, describe, expect, it } from "vitest";
import type { MarginEntry, Work } from "@frontier/schema";
import { flagsIn, looksLoose, partsOfFolder } from "../src/studio/bringIn.js";
import { namesIn, openingOf, wordsIn } from "../src/studio/names.js";
import { addMember, addPerson, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t?.close());

const TASVA = "04 Inhabitants/Tas'va.md";
const ELOM = "04 Inhabitants/Elom.md";
const NOTES: Record<string, string> = {
  [TASVA]:
    "---\naliases: [The Architect]\n---\nTas’va is the divine of judgment. Unable to overpower Elom directly, Tas’va manipulated [[Rogim]] into casting Elom into the Void.\n",
  [ELOM]: "# Elom\n\nElom is the divine force of life and inspiration.\n",
  "04 Inhabitants/Rogim.md": "# Rogim\n\nRogim is the Witness.\n",
  "99 Appendices/07 Book Project/Chapters/02 The Sealing.md":
    "# II. The Sealing\n\nWhen Tas'va discovered the betrayal, he exiled Elom to the Void.\n",
  "99 Appendices/07 Book Project/Chapters/01 The Contraction.md":
    "# I. The Contraction\n\nBefore the three there was one.\n",
  "99 Appendices/07 Book Project/_working canon notes.md":
    "# Notes\n- exile [H4: Elom/Tas'va files say Tas'va tricked Rogim] and again [H4: Elom/Tas'va files say Tas'va tricked Rogim]\n- [H8 arithmetic issue]\n",
};
const CHAPTER = "When Tas'va discovered the betrayal, he exiled Elom to the Void.";

interface Results {
  n: number;
  verdict: string;
  path?: string;
  quote?: string;
  name?: string;
}

/** A model that lists the statements given and compares as told. */
function fakeModel(statements: string[], compare: Results[]) {
  const fake: typeof fetch = async (input, init) => {
    if (new URL(String(input)).pathname.endsWith("/models")) return Response.json({ data: [] });
    const { messages } = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    const [system, user] = [messages[0]!.content, messages[1]!.content];
    let answer: object;
    if (system.startsWith("You prepare")) {
      const passage = /=== Passage to check\n([\s\S]*?)\n=== End of passage/.exec(user)![1]!;
      answer = {
        statements: statements
          .filter((w) => passage.includes(w))
          .map((words) => ({ words, claim: words, about: words })),
      };
    } else if (system.startsWith("You check")) {
      answer = {
        results: compare.map((r) => ({
          comment: "Said otherwise.",
          path: "",
          quote: "",
          suggestion: "",
          name: "",
          ...r,
        })),
      };
    } else answer = { results: compare.map((r) => ({ n: r.n, holds: "yes" })) };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
    });
  };
  return fake;
}

async function start(fetch?: typeof globalThis.fetch) {
  t = await makeTestApp({ LOGIN_ATTEMPTS: "1000" }, { ...(fetch ? { fetch } : {}), settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
}

const send = (method: "PATCH" | "DELETE", url: string, payload?: object, cookie = t.cookie) =>
  t.app.inject({ method, url, headers: { cookie }, ...(payload ? { payload } : {}) });

async function newWork(body: object = { title: "The Hum" }): Promise<Work> {
  const res = await t.post("/api/studio/works", body);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().work;
}

describe("finding names", () => {
  const notes = [
    { path: "a/Spirescale Moth.md", title: "Spirescale Moth", aliases: ["Ghost-shag"] },
    { path: "a/Moth.md", title: "Moth", aliases: [] },
    { path: "a/Tas'va.md", title: "Tas’va", aliases: ["The Architect"] },
    { path: "b/Adur.md", title: "Adur", aliases: [] },
    { path: "c/Adur.md", title: "Adur", aliases: [] },
    { path: "99 Appendices/x/Elom.md", title: "Elom", aliases: [] },
    { path: "a/It.md", title: "It", aliases: [] },
  ];

  it("finds whole names and aliases, the longest first, whatever the apostrophe", () => {
    const found = namesIn(
      "The architect looked. A Spirescale Moth, not a mothball. Tas’va and Tas'va. It is so.",
      notes,
    );
    expect(found.map((f) => [f.path, f.name, f.count])).toEqual([
      ["a/Tas'va.md", "The architect", 3],
      ["a/Spirescale Moth.md", "Spirescale Moth", 1],
    ]);
  });

  it("leaves out a name two entries share, and files in the appendices", () => {
    expect(namesIn("Adur and Elom.", notes)).toEqual([]);
  });

  it("counts words and takes an entry's opening", () => {
    expect(wordsIn("One — two, three.\n\nFour")).toBe(4);
    expect(
      openingOf("# Head\n\n![[a.png]]\n\nThe **moth** of [[Places/Adur|the south]].\n\nMore."),
    ).toBe("The moth of the south.");
  });
});

describe("bringing writing in", () => {
  it("puts chapters first in the order of their names, and reads a notes file's flags once each", () => {
    const parts = partsOfFolder(
      Object.entries(NOTES)
        .filter(([p]) => p.startsWith("99 "))
        .map(([path, text]) => ({ path, text })),
      "99 Appendices/07 Book Project",
    );
    expect(parts.map((p) => [p.title, p.role])).toEqual([
      ["I. The Contraction", "chapter"],
      ["II. The Sealing", "chapter"],
      ["working canon notes", "notes"],
    ]);
    // Numbered chapters in a folder are one work; loose pieces are a work each.
    expect(looksLoose(parts, "99 Appendices/07 Book Project")).toBe(false);
    const loose = partsOfFolder(
      ["Niran-among-Men.md", "Moth-Script.md", "Story Outline.md"].map((n) => ({
        path: `99 Appendices/02 My Works/${n}`,
        text: "Words.",
      })),
      "99 Appendices/02 My Works",
    );
    expect(loose.map((p) => p.role)).toEqual(["chapter", "chapter", "other"]);
    expect(looksLoose(loose, "99 Appendices/02 My Works")).toBe(true);
    expect(parts[1]!.text).toBe(`${CHAPTER}\n`);
    expect(flagsIn(parts[2]!.text)).toEqual([
      "H4: Elom/Tas'va files say Tas'va tricked Rogim",
      "H8: arithmetic issue",
    ]);
  });
});

describe("Studio", () => {
  it("keeps works beside the library: made, changed, parts added, moved and removed", async () => {
    await start();
    const work = await newWork();
    expect(work).toMatchObject({ title: "The Hum", kind: "story", standing: "outside" });
    expect(work.parts).toHaveLength(1);

    const added = (await t.post(`/api/studio/works/${work.id}/parts`, { title: "Two" })).json();
    const first = work.parts[0]!.id;
    const second = added.part.id as string;
    await send("PATCH", `/api/studio/works/${work.id}/parts/${second}`, { before: first });
    const moved = (await t.get(`/api/studio/works/${work.id}`)).json().work as Work;
    expect(moved.parts.map((p) => p.id)).toEqual([second, first]);

    const changed = await send("PATCH", `/api/studio/works/${work.id}`, {
      standing: "in-world",
      teller: "A historian",
      avoid: ["light in jars"],
    });
    expect(changed.json().work).toMatchObject({ standing: "in-world", avoid: ["light in jars"] });

    expect((await send("DELETE", `/api/studio/works/${work.id}/parts/${second}`)).statusCode).toBe(
      200,
    );
    // A work keeps at least one part.
    expect((await send("DELETE", `/api/studio/works/${work.id}/parts/${first}`)).statusCode).toBe(
      400,
    );

    const shelf = (await t.get("/api/studio/works")).json();
    expect(shelf.works).toHaveLength(1);
    // Nothing of it is in the library or its search.
    expect((await t.get("/api/search?q=Hum")).json().results).toEqual([]);

    expect((await send("DELETE", `/api/studio/works/${work.id}`)).statusCode).toBe(200);
    expect((await t.get(`/api/studio/works/${work.id}`)).statusCode).toBe(404);
  });

  it("finds the entries a part names, pins their version, and says when one changed since", async () => {
    await start();
    const work = await newWork();
    const part = work.parts[0]!.id;
    const url = `/api/studio/works/${work.id}/parts/${part}`;
    const saved = (await send("PATCH", url, { text: CHAPTER })).json();
    expect(saved.part.words).toBe(11);
    const lore = saved.lore as MarginEntry[];
    expect(lore.map((l) => [l.path, l.name, l.changed])).toEqual([
      [TASVA, "Tas'va", false],
      [ELOM, "Elom", false],
    ]);
    expect(lore[1]!.quote).toBe("Elom is the divine force of life and inspiration.");

    // The entry is published again: the part is told, and is never rewritten.
    t.repo.pushFromOutside({ [ELOM]: "# Elom\n\nElom is the Dreamer.\n" });
    await t.services.sync();
    const after = (await t.get(url)).json();
    expect(after.text).toBe(CHAPTER);
    expect((after.lore as MarginEntry[]).map((l) => l.changed)).toEqual([false, true]);

    const fine = (await t.post(`${url}/fine`, { path: ELOM })).json();
    expect((fine.lore as MarginEntry[]).map((l) => l.changed)).toEqual([false, false]);

    const appears = (await t.get(`/api/studio/appears?path=${encodeURIComponent(ELOM)}`)).json();
    expect(appears.works).toEqual([
      {
        work: work.id,
        title: "The Hum",
        kind: "story",
        standing: "outside",
        parts: [{ id: part, title: "" }],
      },
    ]);

    // A name the text no longer holds is let go.
    const cut = (await send("PATCH", url, { text: "Tas'va alone." })).json();
    expect((cut.lore as MarginEntry[]).map((l) => l.path)).toEqual([TASVA]);
  });

  it("brings a folder in from the appendices as a copy, with its notes as ledger rows", async () => {
    await start();
    const offers = (await t.get("/api/studio/works")).json().offers;
    expect(offers).toEqual([
      {
        folder: "99 Appendices/07 Book Project",
        title: "Book Project",
        // The chapters are the work; the notes file is listed, and not counted as one.
        parts: 2,
        words: expect.any(Number),
        files: [
          expect.objectContaining({ title: "I. The Contraction", role: "chapter" }),
          expect.objectContaining({ title: "II. The Sealing", role: "chapter" }),
          expect.objectContaining({ title: "working canon notes", role: "notes" }),
        ],
        flags: 2,
        each: false,
        kind: "story",
      },
    ]);
    const res = await t.post("/api/studio/bring-in", {
      folder: "99 Appendices/07 Book Project",
      standing: "in-world",
      title: "The History",
    });
    expect(res.statusCode, res.body).toBe(200);
    const work = res.json().works[0] as Work;
    expect(work).toMatchObject({ title: "The History", standing: "in-world" });
    // The notes file is not a chapter; its flags are in the ledger all the same.
    expect(work.parts.map((p) => p.title)).toEqual(["I. The Contraction", "II. The Sealing"]);
    expect(work.parts[1]!.pins.map((p) => p.path)).toEqual([TASVA, ELOM]);
    expect(work.ledger.map((r) => [r.kind, r.from, r.comment])).toEqual([
      ["note", "notes", "H4: Elom/Tas'va files say Tas'va tricked Rogim"],
      ["note", "notes", "H8: arithmetic issue"],
    ]);
    // The files stay in the library, and the folder is not offered twice.
    expect(
      t.services.index.note("99 Appendices/07 Book Project/_working canon notes.md"),
    ).toBeDefined();
    const shelf = (await t.get("/api/studio/works")).json();
    expect(shelf.offers).toEqual([]);
    // What a card shows: where to go on, how far along, the first words, what changed.
    expect(shelf.works[0]).toMatchObject({
      parts: 2,
      open: 2,
      statuses: { sketch: 0, draft: 2, final: 0 },
      excerpt: "Before the three there was one.",
      changed: 0,
    });
    // Nothing was edited yet, so going on starts at the beginning.
    expect(shelf.works[0].last.part).toBe(work.parts[0]!.id);
    await t.repo.pushFromOutside({ [TASVA]: `${NOTES[TASVA]}\nJudgment is patient.\n` });
    await t.services.sync();
    expect((await t.get("/api/studio/works")).json().works[0].changed).toBe(1);

    // Chosen files only, the notes file as a part if ticked, and no rows when the flags are off.
    const picked = await t.post("/api/studio/bring-in", {
      folder: "99 Appendices/07 Book Project",
      include: [
        "99 Appendices/07 Book Project/Chapters/02 The Sealing.md",
        "99 Appendices/07 Book Project/_working canon notes.md",
      ],
      flags: false,
    });
    const second = picked.json().works[0] as Work;
    expect(second.parts.map((p) => p.title)).toEqual(["II. The Sealing", "working canon notes"]);
    expect(second.ledger).toEqual([]);
    expect(
      (
        await t.post("/api/studio/bring-in", {
          folder: "99 Appendices/07 Book Project",
          include: [],
        })
      ).statusCode,
    ).toBe(400);
    expect((await t.post("/api/studio/bring-in", { folder: "04 Inhabitants" })).statusCode).toBe(
      400,
    );
  });

  it("reads a part for continuity into the ledger, and keeps the author's rulings", async () => {
    await start(
      fakeModel(
        ["he exiled Elom to the Void", "Old Teshet"],
        [
          {
            n: 1,
            verdict: "contradicts",
            path: TASVA,
            quote: "manipulated Rogim into casting Elom into the Void",
          },
          { n: 2, verdict: "new", name: "Teshet" },
        ],
      ),
    );
    t.keys = { openrouter: "sk-or-test-key-1234" };
    await t.put("/api/settings/ai", { models: { conversation: "test/talker" } });
    const work = await newWork({ title: "Book", standing: "in-world" });
    const part = work.parts[0]!.id;
    const url = `/api/studio/works/${work.id}/parts/${part}`;
    await send("PATCH", url, { text: `${CHAPTER} Old Teshet watched.` });

    const read = async () => {
      const res = await t.post(`${url}/read`, {});
      expect(res.statusCode, res.body).toBe(200);
      const last = [...res.body.matchAll(/^event: (\w+)\ndata: (.*)$/gm)].at(-1)!;
      expect(last[1], last[2]).toBe("done");
      return JSON.parse(last[2]!).work as Work;
    };
    let ledger = (await read()).ledger;
    expect(ledger.map((r) => [r.kind, r.anchor, r.source?.path ?? null, r.from])).toEqual([
      ["lore", "he exiled Elom to the Void", TASVA, "read"],
      ["new", "Old Teshet", null, "read"],
    ]);

    // "This author's account" settles it: the next read stays quiet about it.
    const ruled = await send("PATCH", `/api/studio/works/${work.id}/ledger/${ledger[0]!.id}`, {
      answer: "author",
    });
    expect(ruled.json().work.ledger[0].answer).toBe("author");
    ledger = (await read()).ledger;
    expect(ledger.map((r) => [r.kind, r.answer])).toEqual([
      ["lore", "author"],
      ["new", null],
    ]);

    // "Propose to the lore" leaves the author's own note on the entry; the entry is untouched.
    const before = t.services.index.note(TASVA)!.text;
    const proposed = await send("PATCH", `/api/studio/works/${work.id}/ledger/${ledger[0]!.id}`, {
      answer: "propose",
    });
    expect(proposed.json().noted).toBe(TASVA);
    const notes = (await t.get(`/api/notes?path=${encodeURIComponent(TASVA)}`)).json().notes;
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe("From Book");
    expect(notes[0].text).toContain("he exiled Elom to the Void");
    expect(t.services.index.note(TASVA)!.text).toBe(before);
  });

  it("proposes nothing from a work outside canon, and is closed to readers", async () => {
    await start();
    const work = await newWork();
    const row = (
      await t.post(`/api/studio/works/${work.id}/ledger`, { comment: "Her eyes are grey." })
    ).json().work.ledger[0];
    const url = `/api/studio/works/${work.id}/ledger/${row.id}`;
    expect((await send("PATCH", url, { answer: "propose" })).statusCode).toBe(403);
    expect((await send("PATCH", url, { answer: "keep" })).json().work.ledger[0].answer).toBe(
      "keep",
    );

    const reader = await addPerson(t, "Rea", "rea@example.com");
    const project = (await t.server.projects.all())[0]!;
    await addMember(t, project.id, reader.id, "reader");
    for (const path of ["/api/studio/works", `/api/studio/works/${work.id}`]) {
      const res = await t.app.inject({
        method: "GET",
        url: path,
        headers: { cookie: reader.cookie },
      });
      expect(res.statusCode, path).toBe(403);
    }
    const appears = await t.app.inject({
      method: "GET",
      url: `/api/studio/appears?path=${encodeURIComponent(ELOM)}`,
      headers: { cookie: reader.cookie },
    });
    expect(appears.json().works).toEqual([]);
  });
});
