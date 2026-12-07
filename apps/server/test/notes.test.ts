/**
 * Stage 43: private notes on entries. Each person's own (never another writer's, never a
 * reader's), follow-ups three levels deep, moves, delete and Undo, following a rename, search,
 * the AI help reading the notes that allow it, and a picture's prompt kept as a note.
 */
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { PictureTry, type PrivateNote } from "@frontier/schema";
import { PrivateNoteStore } from "../src/notes/store.js";
import { addMember, addPerson, type Client, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t.close());

const KEY = "sk-or-test-key-1234";
const ROAD = "03 Places/Long Road.md";
const q = encodeURIComponent(ROAD);

/** Stands in for OpenRouter: chat calls answer one rewrite, picture calls a small PNG. */
async function start() {
  const png = await sharp({ create: { width: 6, height: 4, channels: 3, background: "#aa7733" } })
    .png()
    .toBuffer();
  const calls: { messages?: { role: string; content: string }[] }[] = [];
  const fake: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/key")) return Response.json({ data: { label: "test" } });
    if (path.endsWith("/models")) return Response.json({ data: [] });
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    if (!body.messages) {
      return Response.json({ data: [{ b64_json: png.toString("base64") }], usage: { cost: 0.04 } });
    }
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ text: "The toll is salt." }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
    });
  };
  t = await makeTestApp(
    { UPLOAD_FOLDER: "99 Appendices/Images", LOGIN_ATTEMPTS: "1000" },
    { fetch: fake, settleMs: 0 },
  );
  await t.login();
  t.repo.pushFromOutside({ [ROAD]: "# Long Road\n\nA road paid in salt.\n" });
  await t.services.sync();
  t.keys = { openrouter: KEY };
  await t.put("/api/settings/ai", {
    models: { conversation: "test/talker", art: "test/painter" },
    artStyle: "Ink.",
  });
  return calls;
}

const patch = (url: string, payload: unknown, cookie = t.cookie) =>
  t.app.inject({ method: "PATCH", url, payload: payload as object, headers: { cookie } });

const add = async (body: Record<string, unknown>) => {
  const res = await t.post("/api/notes", { path: ROAD, ...body });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().note as PrivateNote;
};
const list = async () => (await t.get(`/api/notes?path=${q}`)).json().notes as PrivateNote[];

describe("private notes", () => {
  it("are added, listed in order with their follow-ups, changed and deleted", async () => {
    await start();
    const a = await add({ title: "Secret", text: "She skims the weights." });
    const b = await add({ text: "Check her age." });
    // A new note goes first; a follow-up after the others, and starts with its note's setting.
    await patch(`/api/notes/${a.id}`, { ai: false });
    const f1 = await add({ parent: a.id, text: "Only Ruun knows." });
    const f2 = await add({ parent: a.id, text: "Foreshadow it." });
    expect(f1.ai).toBe(false);
    expect((await list()).map((n) => n.id)).toEqual([b.id, a.id, f1.id, f2.id]);

    const changed = await patch(`/api/notes/${b.id}`, { title: "To check", text: "Her age." });
    expect(changed.json().note).toMatchObject({ title: "To check", text: "Her age." });
    expect(changed.json().note.editedAt).not.toBeNull();

    // Deleting a note deletes its follow-ups; Undo brings all of them back.
    expect((await t.del(`/api/notes/${a.id}`)).statusCode).toBe(200);
    expect((await list()).map((n) => n.id)).toEqual([b.id]);
    const back = await t.post(`/api/notes/${a.id}/restore`, {});
    expect(back.statusCode, back.body).toBe(200);
    expect((await list()).map((n) => n.id)).toEqual([b.id, a.id, f1.id, f2.id]);
    expect((await t.post(`/api/notes/${a.id}/restore`, {})).statusCode).toBe(404);

    // Kept in the state folder, read again by a new store.
    const again = new PrivateNoteStore(join(t.services.config.dataDir, "state"), t.services.files);
    const owner = (await t.server.people.all())[0]!.id;
    expect(await again.forPath(owner, ROAD)).toHaveLength(4);
  });

  it("go at most three levels deep, and move with their follow-ups", async () => {
    await start();
    const a = await add({ text: "a" });
    const b = await add({ parent: a.id, text: "b" });
    const c = await add({ parent: b.id, text: "c" });
    expect((await t.post("/api/notes", { path: ROAD, parent: c.id, text: "d" })).statusCode).toBe(
      400,
    );
    const top = await add({ text: "top" });
    // Moving "a" (three levels) under "top" would make four.
    expect(
      (await t.post(`/api/notes/${a.id}/move`, { parent: top.id, before: null })).statusCode,
    ).toBe(400);
    // Nor under its own follow-up.
    expect((await t.post(`/api/notes/${a.id}/move`, { parent: c.id })).statusCode).toBe(400);
    // "b" with "c" goes to the entry, before "top".
    const moved = await t.post(`/api/notes/${b.id}/move`, { parent: null, before: top.id });
    expect(moved.statusCode, moved.body).toBe(200);
    expect(moved.json().notes.map((n: PrivateNote) => [n.text, n.parent])).toEqual([
      ["b", null],
      ["c", b.id],
      ["top", null],
      ["a", null],
    ]);
  });

  it("are each person's own: another writer neither sees nor changes them, a reader has none", async () => {
    await start();
    const projectId = (await t.server.projects.all())[0]!.id;
    const wren: Client = await addPerson(t, "Wren Writer", "wren@example.com");
    const rhea: Client = await addPerson(t, "Rhea Reader", "rhea@example.com");
    await addMember(t, projectId, wren.id, "writer");
    await addMember(t, projectId, rhea.id, "reader");
    const mine = await add({ text: "Mine." });

    expect((await wren.get(`/api/notes?path=${q}`)).json().notes).toEqual([]);
    expect((await patch(`/api/notes/${mine.id}`, { text: "x" }, wren.cookie)).statusCode).toBe(404);
    expect((await wren.del(`/api/notes/${mine.id}`)).statusCode).toBe(404);
    expect((await wren.post(`/api/notes/${mine.id}/move`, { parent: null })).statusCode).toBe(404);
    // Wren's own note under the owner's is refused as not there.
    expect(
      (await wren.post("/api/notes", { path: ROAD, parent: mine.id, text: "y" })).statusCode,
    ).toBe(404);
    const theirs = await wren.post("/api/notes", { path: ROAD, text: "Wren's." });
    expect(theirs.statusCode).toBe(200);
    expect((await list()).map((n) => n.text)).toEqual(["Mine."]);
    expect((await wren.get("/api/notes/search?q=mine")).json().results).toEqual([]);

    expect((await rhea.get(`/api/notes?path=${q}`)).statusCode).toBe(403);
    expect((await rhea.post("/api/notes", { path: ROAD, text: "z" })).statusCode).toBe(403);
  });

  it("refuses a path that is not an entry", async () => {
    await start();
    expect((await t.post("/api/notes", { path: "a.png", text: "x" })).statusCode).toBe(400);
    expect((await t.post("/api/notes", { path: "../x.md", text: "x" })).statusCode).toBe(400);
  });

  it("follow their entry when a rename is saved", async () => {
    await start();
    await add({ text: "Follows." });
    const to = "03 Places/Salt Road.md";
    const res = await t.post("/api/renames", { from: ROAD, to });
    const plan = (
      await t.post("/api/publish/plan", { draftIds: [], renameIds: [res.json().id] })
    ).json();
    await t.post("/api/publish/confirm", {
      planId: plan.planId,
      confirmedMergeIds: [],
      message: "Rename",
    });
    expect(await list()).toEqual([]);
    const moved = (await t.get(`/api/notes?path=${encodeURIComponent(to)}`)).json().notes;
    expect(moved).toHaveLength(1);
  });

  it("are found by search only when they allow it", async () => {
    await start();
    const n = await add({ title: "Secret", text: "She skims the Varn weights." });
    await add({ text: "Hidden barrels.", ai: false });
    const found = (await t.get("/api/notes/search?q=varn%20skims")).json().results;
    expect(found).toEqual([
      { path: ROAD, title: "Long Road", snippet: expect.stringContaining("Varn weights") },
    ]);
    expect((await t.get("/api/notes/search?q=barrels")).json().results).toEqual([]);
    await patch(`/api/notes/${n.id}`, { ai: false });
    expect((await t.get("/api/notes/search?q=varn")).json().results).toEqual([]);
  });

  it("are read by the writing help when they allow it, and not otherwise", async () => {
    const calls = await start();
    const n = await add({ title: "Secret", text: "The toll-keeper is a smuggler." });
    await add({ text: "Never tell anyone about the cellar.", ai: false });
    const ask = () =>
      t.post("/api/write/rewrite", {
        path: ROAD,
        passage: "A road paid in salt.",
        how: "shorter",
      });
    expect((await ask()).statusCode).toBe(200);
    const sent = JSON.stringify(calls.at(-1));
    expect(sent).toContain("The toll-keeper is a smuggler.");
    expect(sent).not.toContain("cellar");
    await patch(`/api/notes/${n.id}`, { ai: false });
    await ask();
    expect(JSON.stringify(calls.at(-1))).not.toContain("smuggler");
  });

  it("keep a picture's prompt when asked, with the picture", async () => {
    await start();
    const made = PictureTry.parse(
      (
        await t.post("/api/pictures", {
          entry: ROAD,
          prompt: "A salt road at dusk.",
          style: "Ink.",
        })
      ).json().try,
    );
    const res = await t.post(`/api/pictures/${made.id}/insert`, { name: "Road", keepNote: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(await list()).toMatchObject([
      {
        title: "Road.png",
        text: "A salt road at dusk.\n\nStyle: Ink.",
        picture: "99 Appendices/Images/Road.png",
        ai: true,
      },
    ]);
    const other = PictureTry.parse(
      (await t.post("/api/pictures", { entry: ROAD, prompt: "Again." })).json().try,
    );
    await t.post(`/api/pictures/${other.id}/insert`, { name: "Road two" });
    expect(await list()).toHaveLength(1);
  });
});
