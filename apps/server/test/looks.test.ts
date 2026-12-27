/**
 * Stage 81b: look sheets. One per entry beside the library, lines marked by where they came from,
 * a draft from a model whose quotes are checked word for word, the parts of a prompt from a
 * passage, and following a rename. That they are the writers' is in projectRoles.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { LookDraft, LookSheet, LookView } from "@frontier/schema";
import { inEntry } from "../src/ai/lookSheet.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t?.close());

const MOTH = "05 Fauna/Spirescale Moth.md";
const NOTES: Record<string, string> = {
  [MOTH]:
    "# Spirescale Moth\n\nThe Spirescale Moth boasts a wingspan of 15–20 feet. Its body and wings are covered in a thick layer of white “proto-feathers”, often called *ghost-shag*.\n\n![[moth.png]]\n",
  "99 Appendices/Images/moth.png": "not really a picture",
  "99 Appendices/02 My Works/Script.md": "# Script\n\nA moth.\n",
};

/** A model that answers a sheet with the lines given, and a scene with fixed parts. */
function fakeModel(quotes: string[], gaps: string[]) {
  const asked: { system: string; user: string }[] = [];
  const fake: typeof fetch = async (input, init) => {
    if (new URL(String(input)).pathname.endsWith("/models")) return Response.json({ data: [] });
    const { messages } = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
    asked.push({ system: messages[0]!.content, user: messages[1]!.content });
    const answer = messages[0]!.content.startsWith("You read one entry")
      ? { lines: quotes.map((quote) => ({ quote })), gaps }
      : {
          action: "The moth lands.\nSoftly.",
          setting: "A purple canopy at dusk",
          camera: "",
          light: "low",
        };
    return Response.json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
    });
  };
  return { fake, asked };
}

async function start(fetch?: typeof globalThis.fetch) {
  t = await makeTestApp({ LOGIN_ATTEMPTS: "1000" }, { ...(fetch ? { fetch } : {}), settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
}

const sheetUrl = (path: string) => `/api/studio/looks/sheet?path=${encodeURIComponent(path)}`;
const line = (n: number, text: string, source: "lore" | "choice" | "improvised") => ({
  id: `line${n}`.padEnd(12, "0"),
  text,
  source,
  variant: null,
});

describe("quotes", () => {
  it("hold whatever the marks of emphasis or the kind of quote mark", () => {
    expect(inEntry(NOTES[MOTH]!, 'white "proto-feathers", often called ghost-shag')).toBe(true);
    expect(inEntry(NOTES[MOTH]!, "a wingspan of 30 feet")).toBe(false);
    expect(inEntry(NOTES[MOTH]!, "  ")).toBe(false);
  });
});

describe("look sheets", () => {
  it("start empty, with the entry's pictures to approve", async () => {
    await start();
    const view: LookView = (await t.get(sheetUrl(MOTH))).json();
    expect(view).toMatchObject({ title: "Spirescale Moth", exists: true, sheet: null, stale: [] });
    expect(view.images).toEqual(["99 Appendices/Images/moth.png"]);
    expect((await t.get("/api/studio/looks")).json().looks).toEqual([]);
    // A sheet is of an entry of the lore: not of a file in the appendices, nor of nothing.
    expect((await t.get(sheetUrl("99 Appendices/02 My Works/Script.md"))).statusCode).toBe(404);
    expect((await t.get(sheetUrl("05 Fauna/Nothing.md"))).statusCode).toBe(404);
  });

  it("are saved with a version, and a line is from the lore only word for word", async () => {
    await start();
    const body = {
      path: MOTH,
      lines: [
        line(1, "a wingspan of 15–20 feet", "lore"),
        line(2, "a wingspan of 30 feet", "lore"),
        line(3, "Wings plain white, no markings", "choice"),
      ],
      never: ["coloured wing markings", "coloured wing markings"],
      variants: ["Wild", "Domesticated mount"],
      refs: ["99 Appendices/Images/moth.png", "99 Appendices/Images/gone.png", MOTH],
      gaps: [{ text: "the colour of its eyes", left: false }],
    };
    const saved: LookSheet = (await t.put("/api/studio/looks/sheet", body)).json().sheet;
    expect(saved.version).toBe(1);
    expect(saved.lines.map((l) => l.source)).toEqual(["lore", "choice", "choice"]);
    expect(saved.never).toEqual(["coloured wing markings"]);
    expect(saved.refs).toEqual(["99 Appendices/Images/moth.png"]);
    expect(saved.commit).not.toBe("");

    const again: LookSheet = (await t.put("/api/studio/looks/sheet", body)).json().sheet;
    expect(again.version).toBe(2);
    const wall = (await t.get("/api/studio/looks")).json().looks;
    expect(wall).toHaveLength(1);
    expect(wall[0]).toMatchObject({
      path: MOTH,
      title: "Spirescale Moth",
      lines: 3,
      fromLore: 1,
      open: 1,
      version: 2,
      picture: "99 Appendices/Images/moth.png",
      stale: 0,
    });

    // The library, its search and the entry itself know nothing of the sheet.
    expect((await t.get("/api/search?q=markings")).body).not.toContain("plain white");
    expect((await t.get(`/api/entries?path=${encodeURIComponent(MOTH)}`)).body).not.toContain(
      "plain white",
    );
  });

  it("say which lore lines the entry no longer holds", async () => {
    await start();
    const l = line(1, "a wingspan of 15–20 feet", "lore");
    await t.put("/api/studio/looks/sheet", { path: MOTH, lines: [l] });
    t.repo.pushFromOutside({ [MOTH]: "# Spirescale Moth\n\nIts wingspan is 40 feet.\n" });
    await t.services.sync();
    const view: LookView = (await t.get(sheetUrl(MOTH))).json();
    expect(view.stale).toEqual([l.id]);
    expect(view.sheet!.lines[0]!.source).toBe("lore");
    expect((await t.get("/api/studio/looks")).json().looks[0].stale).toBe(1);
  });

  it("follow their entry when a rename is saved, and can be deleted", async () => {
    await start();
    await t.put("/api/studio/looks/sheet", { path: MOTH, lines: [] });
    const to = "05 Fauna/Ghost Moth.md";
    const res = await t.post("/api/renames", { from: MOTH, to });
    const plan = (
      await t.post("/api/publish/plan", { draftIds: [], renameIds: [res.json().id] })
    ).json();
    await t.post("/api/publish/confirm", {
      planId: plan.planId,
      confirmedMergeIds: [],
      message: "Rename",
    });
    expect((await t.get(sheetUrl(to))).json().sheet).toMatchObject({ path: to, version: 1 });
    const gone = await t.app.inject({
      method: "DELETE",
      url: sheetUrl(to),
      headers: { cookie: t.cookie },
    });
    expect(gone.statusCode).toBe(200);
    expect((await t.get("/api/studio/looks")).json().looks).toEqual([]);
  });
});

describe("what a model does", () => {
  it("drafts lines that count as lore only when the entry holds them, and saves nothing", async () => {
    const model = fakeModel(
      [
        "a wingspan of 15–20 feet",
        "A wingspan of 15–20 feet",
        "glowing red eyes",
        "white “proto-feathers”,\noften called ghost-shag",
      ],
      ["the colour of its eyes", "the colour of its eyes", "x"],
    );
    await start(model.fake);
    t.keys = { openrouter: "sk-or-test-key-1234" };
    await t.put("/api/settings/ai", { models: { conversation: "test/talker" } });
    const res = await t.post("/api/studio/looks/draft", { path: MOTH });
    expect(res.statusCode, res.body).toBe(200);
    const draft: LookDraft = res.json();
    expect(draft.lines.map((l) => [l.text, l.source])).toEqual([
      ["a wingspan of 15–20 feet", "lore"],
      ["glowing red eyes", "improvised"],
      ["white “proto-feathers”, often called ghost-shag", "lore"],
    ]);
    expect(draft.unquoted).toBe(1);
    expect(draft.gaps).toEqual([{ text: "the colour of its eyes", left: false }]);
    expect(model.asked[0]!.user).toContain("Spirescale Moth boasts");
    expect((await t.get(sheetUrl(MOTH))).json().sheet).toBeNull();
  });

  it("turns a passage into the parts no sheet holds", async () => {
    const model = fakeModel([], []);
    await start(model.fake);
    t.keys = { openrouter: "sk-or-test-key-1234" };
    await t.put("/api/settings/ai", { models: { conversation: "test/talker" } });
    const res = await t.post("/api/studio/looks/scene", {
      passage: "The moth came down through the canopy at dusk.",
      paths: [MOTH],
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      action: "The moth lands. Softly.",
      setting: "A purple canopy at dusk",
      camera: "",
      light: "low",
    });
    expect(model.asked[0]!.user).toContain("Subjects with a look sheet: Spirescale Moth");
  });

  it("does not run without a key", async () => {
    await start();
    const res = await t.post("/api/studio/looks/draft", { path: MOTH });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
  });
});
