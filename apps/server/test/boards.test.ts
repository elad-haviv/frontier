/** Stage 90: Workshop's boards, by hand and through a chat. */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BoardView } from "@frontier/schema";
import { makeTestApp, type TestApp } from "./helpers/app.js";

const HARVEST = "05 Life/Harvest.md";
let t: TestApp;
beforeEach(async () => {
  t = await makeTestApp({ LOGIN_ATTEMPTS: "1000" }, { settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside({ [HARVEST]: "# Harvest\n\nThey fly at dawn.\n" });
  await t.services.sync();
});
afterEach(() => t.close());

const send = (method: "PATCH" | "DELETE" | "PUT", url: string, payload?: object) =>
  t.app.inject({ method, url, headers: { cookie: t.cookie }, ...(payload ? { payload } : {}) });
async function make(body: object = { title: "The mist" }): Promise<BoardView> {
  const res = await t.post("/api/boards", body);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().board;
}
async function add(id: string, ...cards: object[]): Promise<BoardView> {
  const res = await t.post(`/api/boards/${id}/cards`, { cards });
  expect(res.statusCode, res.body).toBe(200);
  return res.json().board;
}

describe("boards", () => {
  it("keeps cards in groups and loose ones where there is room", async () => {
    const b = await make({ title: "The mist", question: "What is there?", groups: ["Canyons"] });
    const now = await add(
      b.id,
      { text: "A spider", group: "canyons" },
      { text: "A bird", group: "In the air" },
      { text: "Loose one" },
      { text: "Loose two" },
    );
    expect(now.groups.map((g) => g.name)).toEqual(["Canyons", "In the air"]);
    expect(now.cards[0]).toMatchObject({ by: "person", app: null, who: null, standing: "board" });
    const places = [...now.groups, ...now.cards.slice(2)].map((o) => `${o.x},${o.y}`);
    expect(new Set(places).size).toBe(4);
    const list = (await t.get("/api/boards")).json().boards;
    expect(list[0]).toMatchObject({ title: "The mist", cards: 4, groups: 2, sessions: 0 });
  });

  it("makes room under a group that grows", async () => {
    const b = await make({ title: "B", groups: ["1", "2", "3", "4", "5"] });
    const under = b.groups[4]!;
    expect(under.x).toBe(b.groups[0]!.x);
    const cards = Array.from({ length: 6 }, (_, i) => ({ text: `card ${i}`, group: "1" }));
    const now = await add(b.id, ...cards);
    expect(now.groups[4]!.y).toBeGreaterThan(under.y + 200);
    expect(now.groups[1]).toEqual(b.groups[1]);
  });

  it("moves, orders and sets aside cards, and frees the cards of a group taken away", async () => {
    const b = await make({ title: "B", groups: ["One"] });
    let now = await add(b.id, { text: "a", group: "One" }, { text: "b", group: "One" });
    const [a, c] = now.cards;
    const change = async (body: object) => {
      const res = await send("PATCH", `/api/boards/${b.id}/cards`, { changes: [body] });
      expect(res.statusCode, res.body).toBe(200);
      return res.json().board as BoardView;
    };
    now = await change({ id: c!.id, before: a!.id });
    expect(now.cards.map((x) => x.text)).toEqual(["b", "a"]);
    now = await change({ id: a!.id, state: "aside", reason: "No." });
    expect(now.cards[1]).toMatchObject({ standing: "aside", reason: "No." });
    now = await change({ id: a!.id, state: "board" });
    expect(now.cards[1]!.reason).toBe("");
    now = (await send("DELETE", `/api/boards/${b.id}/groups/${now.groups[0]!.id}`)).json().board;
    expect(now.groups).toEqual([]);
    expect(now.cards.every((x) => x.group === null)).toBe(true);
    expect(now.cards[0]!.y).not.toBe(now.cards[1]!.y);
  });

  it("refuses an empty card and a link that is not https", async () => {
    const b = await make();
    expect((await t.post(`/api/boards/${b.id}/cards`, { cards: [{ text: " " }] })).statusCode).toBe(
      400,
    );
    const s = await t.post(`/api/boards/${b.id}/sessions`, { summary: "Talked." });
    const id = s.json().board.sessions[0].id;
    const at = `/api/boards/${b.id}/sessions/${id}`;
    expect((await send("PATCH", at, { link: "javascript:alert(1)" })).statusCode).toBe(400);
    expect((await send("PATCH", at, { link: "https://claude.ai/chat/1" })).statusCode).toBe(200);
  });

  it("follows a card into an entry: waiting, thrown away, then in the world for good", async () => {
    const path = HARVEST;
    const b = await make();
    const card = (await add(b.id, { text: "The toll" })).cards[0]!.id;
    const put = `/api/boards/${b.id}/cards/${card}/entry`;
    expect((await t.post(put, { path })).statusCode).toBe(400);

    const draft = async (id: string) => {
      const entry = (await t.get(`/api/entries?path=${encodeURIComponent(path)}`)).json();
      const res = await send("PUT", "/api/drafts", {
        id,
        path,
        kind: "edit",
        text: `${entry.text}\n\nThe toll.\n`,
        revision: 0,
        baseBlob: entry.blob,
      });
      expect(res.statusCode, res.body).toBe(200);
    };
    const standing = async () =>
      ((await t.get(`/api/boards/${b.id}`)).json().board as BoardView).cards[0]!.standing;

    const first = "boarddraft01";
    await draft(first);
    expect((await t.post(put, { path })).json().board.cards[0]).toMatchObject({
      standing: "waiting",
      entry: { path },
    });
    const aside = { changes: [{ id: card, state: "aside" }] };
    expect((await send("PATCH", `/api/boards/${b.id}/cards`, aside)).statusCode).toBe(400);
    await send("DELETE", `/api/drafts/${first}`);
    expect(await standing()).toBe("chosen");

    const second = "boarddraft02";
    await draft(second);
    expect(await standing()).toBe("waiting");
    const plan = (await t.post("/api/publish/plan", { draftIds: [second], renameIds: [] })).json();
    const done = await t.post("/api/publish/confirm", {
      planId: plan.planId,
      confirmedMergeIds: [],
      message: "Into the world",
    });
    expect(done.statusCode, done.body).toBe(200);
    expect(await standing()).toBe("world");
    // A later change to the entry does not make the card wait again.
    await draft("boarddraft03");
    expect(await standing()).toBe("world");
  });

  it("keeps one session for a chat, and files an old chat under its day", async () => {
    const b = await make();
    const store = t.services.boards;
    const hand = { person: "someone", app: "Claude" };
    const at = (h: number) => new Date(Date.UTC(2026, 11, 30, h));
    await store.addCards(b.id, [{ text: "one", by: "person" }], hand, at(9));
    await store.addCards(b.id, [{ text: "two" }], hand, at(10));
    let now = await store.endSession(b.id, { summary: "Two.", stopped: "Why?" }, hand, at(11));
    expect(now.sessions).toHaveLength(1);
    expect(now.cards.map((c) => c.by)).toEqual(["person", "app"]);
    now = await store.endSession(b.id, { summary: "Two!", stopped: "" }, hand, at(12));
    expect(now.sessions.map((s) => s.summary)).toEqual(["Two!"]);

    await store.addCards(b.id, [{ text: "old" }], hand, at(13));
    now = await store.endSession(
      b.id,
      { summary: "Old.", stopped: "", date: "2026-04-19" },
      hand,
      at(13),
    );
    expect(now.sessions.map((s) => s.at.slice(0, 10))).toEqual(["2026-12-30", "2026-04-19"]);
    expect(now.cards[2]!.at.slice(0, 10)).toBe("2026-04-19");
  });

  it("keeps tasks in order, one worked on at a time, and tells the shelf of the open ones", async () => {
    const b = await make();
    const tasks = [{ text: "למה הוא לוקח אותם" }, { text: "A name" }, { text: "The toll" }];
    const res = await t.post(`/api/boards/${b.id}/tasks`, { tasks });
    expect(res.statusCode, res.body).toBe(200);
    const [why, name, toll] = res.json().added as string[];
    const change = async (...changes: object[]) => {
      const r = await send("PATCH", `/api/boards/${b.id}/tasks`, { changes });
      expect(r.statusCode, r.body).toBe(200);
      return (r.json().board as BoardView).tasks.map((x) => `${x.text}: ${x.state}`);
    };
    await change({ id: why, state: "now" });
    expect(await change({ id: name, state: "now", note: "Short." })).toEqual([
      "למה הוא לוקח אותם: talked",
      "A name: now",
      "The toll: todo",
    ]);
    expect(await change({ id: toll, before: why }, { id: why, state: "done" })).toEqual([
      "The toll: todo",
      "למה הוא לוקח אותם: done",
      "A name: now",
    ]);
    const shelf = async () =>
      (await t.get("/api/boards")).json().boards[0].openTasks.map((x: { text: string }) => x.text);
    expect(await shelf()).toEqual(["A name", "The toll"]);
    await change({ id: name, state: "dropped" });
    expect((await send("DELETE", `/api/boards/${b.id}/tasks/${toll}`)).statusCode).toBe(200);
    expect(await shelf()).toEqual([]);
    expect((await send("DELETE", `/api/boards/${b.id}/tasks/${toll}`)).statusCode).toBe(404);
  });

  it("opens a board kept before there were tasks", async () => {
    const b = await make();
    const file = join(t.services.config.dataDir, "state", "boards", `${b.id}.json`);
    const old = JSON.parse(await readFile(file, "utf8"));
    delete old.tasks;
    await writeFile(file, JSON.stringify(old));
    expect((await t.get(`/api/boards/${b.id}`)).json().board.tasks).toEqual([]);
    expect((await t.get("/api/boards")).json().boards[0].openTasks).toEqual([]);
  });

  it("loses nothing when many change it at once", async () => {
    const b = await make();
    await Promise.all(Array.from({ length: 20 }, (_, i) => add(b.id, { text: `card ${i}` })));
    expect((await t.services.boards.get(b.id)).cards).toHaveLength(20);
  });

  it("is told of in the status, and not in search", async () => {
    const before = t.services.status.snapshot().boards!;
    const b = await make({ title: "Zanzibarium" });
    await add(b.id, { text: "Zanzibarium of the deep" });
    expect(t.services.status.snapshot().boards).toBe(before + 2);
    expect((await t.get("/api/search?q=Zanzibarium")).json().results).toEqual([]);
  });
});
