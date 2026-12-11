import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
let png: Buffer;

beforeAll(async () => {
  t = await makeTestApp({ UPLOAD_FOLDER: "99 Appendices/Images" });
  await t.login();
  png = await sharp({ create: { width: 40, height: 20, channels: 3, background: "#884422" } })
    .png()
    .toBuffer();
});
afterAll(() => t.close());

function upload(filename: string) {
  const boundary = "----frontiertest";
  return t.app.inject({
    method: "POST",
    url: "/api/images",
    headers: { cookie: t.cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}

type Shown = {
  path: string;
  width?: number;
  height?: number;
  unpublished?: boolean;
  pending?: { kind: "delete" | "rename"; id: string; to?: string };
};
const gallery = async () => ((await t.get("/api/gallery")).json() as { images: Shown[] }).images;
const shown = async (path: string) => (await gallery()).find((i) => i.path === path);
const del = (path: string) => t.del(`/api/images?path=${encodeURIComponent(path)}`);
const rename = (path: string, name: string) => t.post("/api/images/rename", { path, name });

async function publishAll() {
  const ids = t.services.drafts.list().map((d) => d.id);
  const renameIds = t.services.drafts.listRenames().map((r) => r.id);
  const plan = (await t.post("/api/publish/plan", { draftIds: ids, renameIds })).json();
  const res = await t.post("/api/publish/confirm", {
    planId: plan.planId,
    confirmedMergeIds: [],
    message: "Images",
  });
  expect(res.statusCode, res.body).toBe(200);
}

describe("renaming and deleting images in the Gallery", () => {
  it("renames an unpublished upload at once, keeping its bytes", async () => {
    const { path } = (await upload("Draft Coast.png")).json();
    const res = await rename(path, "Coastline");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ to: "99 Appendices/Images/Coastline.png", id: null });
    expect(await shown(path)).toBeUndefined();
    expect(await shown("99 Appendices/Images/Coastline.png")).toMatchObject({
      unpublished: true,
      width: 40,
      height: 20,
    });
    const draft = t.services.drafts.byPath("99 Appendices/Images/Coastline.png")!;
    expect((await t.services.drafts.bytes(draft.id)).equals(png)).toBe(true);
  });

  it("deletes an unpublished upload at once", async () => {
    expect((await del("99 Appendices/Images/Coastline.png")).json()).toEqual({ gone: "now" });
    expect(await shown("99 Appendices/Images/Coastline.png")).toBeUndefined();
    expect(t.services.drafts.list()).toEqual([]);
  });

  it("refuses a name taken anywhere in the vault, and a change of kind", async () => {
    const lamp = await rename("99 Appendices/Images/map one.png", "LAMP");
    expect(lamp.statusCode).toBe(400);
    expect(lamp.json().error.message).toMatch(/exists already/);
    const jpg = await rename("99 Appendices/Images/map one.png", "map one.jpg");
    expect(jpg.statusCode).toBe(400);
    expect(jpg.json().error.message).toMatch(/\.png/);
    expect((await rename("01 Places/Harbor/Harbor.md", "x")).statusCode).toBe(404);
  });

  it("renames a published image under 99 Appendices, and the embeds follow when published", async () => {
    const res = await rename("99 Appendices/Images/map one.png", "Sea Map");
    expect(res.statusCode, res.body).toBe(200);
    const { id } = res.json();
    expect(await shown("99 Appendices/Images/map one.png")).toMatchObject({
      pending: { kind: "rename", id, to: "99 Appendices/Images/Sea Map.png" },
    });
    // Renamed again before publishing: still one rename, from where it is.
    const again = (await rename("99 Appendices/Images/map one.png", "Sea Chart")).json();
    expect(t.services.drafts.listRenames()).toHaveLength(1);
    expect(t.services.drafts.listRenames()[0]).toMatchObject({ id: again.id });
    await publishAll();
    expect(t.repo.remoteFiles()).toContain("99 Appendices/Images/Sea Chart.png");
    expect(t.repo.remoteFiles()).not.toContain("99 Appendices/Images/map one.png");
    const text = t.repo.remoteFile("03 Things/Gallery.md")!;
    expect(text).toContain("![[Sea Chart.png]]");
    expect(text).not.toContain("map one");
  });

  it("deletes a published image under 99 Appendices when published, and Undo is a discard", async () => {
    const path = "99 Appendices/Images/photo.png";
    const first = (await del(path)).json();
    expect(first).toMatchObject({ gone: "on_publish" });
    expect(await shown(path)).toMatchObject({ pending: { kind: "delete", id: first.id } });
    // A rename waits until the delete is undone.
    expect((await rename(path, "other")).statusCode).toBe(403);
    expect((await t.del(`/api/drafts/${first.id}`)).statusCode).toBe(200);
    expect(await shown(path)).not.toHaveProperty("pending");

    await del(path);
    await publishAll();
    expect(t.repo.remoteFiles()).not.toContain(path);
    expect(await shown(path)).toBeUndefined();
  });

  it("gives each published image's size in pixels", async () => {
    const lamp = await shown("99 Appendices/Images/lamp.png");
    expect(lamp?.width).toBeGreaterThan(0);
    expect(lamp?.height).toBeGreaterThan(0);
  });

  it("still keeps notes under 99 Appendices append-only", async () => {
    const res = await t.post("/api/renames", {
      from: "99 Appendices/Logs/Session.md",
      to: "99 Appendices/Logs/Old.md",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/append-only/);
  });
});
