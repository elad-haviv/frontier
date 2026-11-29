import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { addMember, addPerson, type Client, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
let reader: Client;
let base: string;

beforeAll(async () => {
  t = await makeTestApp();
  await t.login();
  const first = (await t.server.projects.all())[0]!;
  base = `/api/p/${first.slug}`;
  reader = await addPerson(t, "Reed Reader", "reader@example.com");
  await addMember(t, first.id, reader.id, "reader");
});
afterAll(() => t.close());

const inputs = { seed: 42, edits: [{ at: [1, 2], kind: "mountain" }] };

describe("worlds", () => {
  it("creates, lists newest first, gets, saves and deletes", async () => {
    const a = await t.post(`${base}/worlds`, { name: "Old", inputs });
    expect(a.statusCode).toBe(200);
    const first = a.json().world;
    expect(first).toMatchObject({ name: "Old", revision: 1, inputs });
    expect(first.id).toMatch(/^[a-z0-9]{8}$/);
    await new Promise((r) => setTimeout(r, 5));
    const b = (await t.post(`${base}/worlds`, { name: "New", inputs: {} })).json().world;

    const list = (await t.get(`${base}/worlds`)).json().worlds;
    expect(list.map((w: { name: string }) => w.name)).toEqual(["New", "Old"]);
    expect(Object.keys(list[0]).sort()).toEqual(["id", "name", "revision", "updatedAt"]);

    expect((await t.get(`${base}/worlds/${first.id}`)).json().world).toEqual(first);

    const saved = await t.put(`${base}/worlds/${first.id}`, {
      name: "Renamed",
      inputs: { seed: 7 },
      revision: 1,
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().world).toMatchObject({
      name: "Renamed",
      revision: 2,
      inputs: { seed: 7 },
      createdAt: first.createdAt,
    });
    // Without a name, the name stays.
    const kept = await t.put(`${base}/worlds/${first.id}`, { inputs: { seed: 8 }, revision: 2 });
    expect(kept.json().world).toMatchObject({ name: "Renamed", revision: 3 });
    // Newest first now puts the saved one on top.
    expect((await t.get(`${base}/worlds`)).json().worlds[0].id).toBe(first.id);

    expect((await t.del(`${base}/worlds/${b.id}`)).statusCode).toBe(200);
    expect((await t.get(`${base}/worlds/${b.id}`)).statusCode).toBe(404);
    expect((await t.del(`${base}/worlds/${b.id}`)).statusCode).toBe(404);
    expect((await t.get(`${base}/worlds`)).json().worlds).toHaveLength(1);
    await t.del(`${base}/worlds/${first.id}`);
  });

  it("keeps each world as a file under the project's state folder, so the backup holds it", async () => {
    const w = (await t.post(`${base}/worlds`, { name: "On disk", inputs })).json().world;
    const file = join(t.repo.root, "data", "state", "worlds", `${w.id}.json`);
    expect(existsSync(file)).toBe(true);
    await t.del(`${base}/worlds/${w.id}`);
  });

  it("refuses a stale revision, names the current one, and overwrites nothing", async () => {
    const w = (await t.post(`${base}/worlds`, { name: "Race", inputs: { v: 1 } })).json().world;
    await t.put(`${base}/worlds/${w.id}`, { inputs: { v: 2 }, revision: 1 });
    const stale = await t.put(`${base}/worlds/${w.id}`, { inputs: { v: "lost" }, revision: 1 });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error).toMatchObject({ code: "stale_revision", revision: "2" });
    const now = (await t.get(`${base}/worlds/${w.id}`)).json().world;
    expect(now).toMatchObject({ revision: 2, inputs: { v: 2 } });
  });

  it("refuses oversize and malformed bodies", async () => {
    const huge = { blob: "x".repeat(3 * 1024 * 1024) };
    const big = await t.post(`${base}/worlds`, { name: "Big", inputs: huge });
    expect(big.statusCode).toBe(400);
    const w = (await t.post(`${base}/worlds`, { name: "Ok", inputs: {} })).json().world;
    const bigSave = await t.put(`${base}/worlds/${w.id}`, { inputs: huge, revision: 1 });
    expect(bigSave.statusCode).toBe(400);
    // Just under the limit is kept.
    const fits = await t.put(`${base}/worlds/${w.id}`, {
      inputs: { blob: "x".repeat(2 * 1024 * 1024) },
      revision: 1,
    });
    expect(fits.statusCode).toBe(200);

    for (const body of [
      { inputs: {} },
      { name: "", inputs: {} },
      { name: "   ", inputs: {} },
      { name: "x".repeat(121), inputs: {} },
      { name: 5, inputs: {} },
      { name: "A" },
      { name: "A", inputs: [1, 2] },
      { name: "A", inputs: "text" },
      { name: "A", inputs: null },
    ]) {
      const res = await t.post(`${base}/worlds`, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
      expect(res.json().error.code).toBe("invalid");
    }
    for (const body of [
      { inputs: {} },
      { inputs: {}, revision: 0 },
      { inputs: {}, revision: "1" },
      { revision: 2 },
      { inputs: {}, name: "", revision: 2 },
    ]) {
      expect((await t.put(`${base}/worlds/${w.id}`, body)).statusCode, JSON.stringify(body)).toBe(
        400,
      );
    }
    expect((await t.put(`${base}/worlds/nothing1`, { inputs: {}, revision: 1 })).statusCode).toBe(
      404,
    );
    expect((await t.get(`${base}/worlds/..%2F..%2Fx`)).statusCode).toBeGreaterThanOrEqual(400);
  });

  it("lets a reader read and not write", async () => {
    const w = (await t.post(`${base}/worlds`, { name: "Shared", inputs: {} })).json().world;
    expect(
      (await reader.get(`${base}/worlds`)).json().worlds.map((x: { id: string }) => x.id),
    ).toContain(w.id);
    expect((await reader.get(`${base}/worlds/${w.id}`)).statusCode).toBe(200);
    const denied = [
      await reader.post(`${base}/worlds`, { name: "No", inputs: {} }),
      await reader.put(`${base}/worlds/${w.id}`, { inputs: {}, revision: 1 }),
      await reader.del(`${base}/worlds/${w.id}`),
    ];
    for (const res of denied) {
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe("role_too_low");
    }
    expect((await t.get(`${base}/worlds/${w.id}`)).json().world.revision).toBe(1);
  });

  it("keeps one project's worlds out of another's", async () => {
    const made = await t.post("/api/projects", {
      name: "Second",
      slug: "second",
      start: "empty",
    });
    expect(made.statusCode, made.body).toBe(201);
    const slug = made.json().slug as string;
    const w = (await t.post(`${base}/worlds`, { name: "Only here", inputs: {} })).json().world;
    expect((await t.get(`/api/p/${slug}/worlds`)).json().worlds).toEqual([]);
    expect((await t.get(`/api/p/${slug}/worlds/${w.id}`)).statusCode).toBe(404);
  });
});
