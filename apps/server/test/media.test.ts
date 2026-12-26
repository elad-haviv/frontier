import sharp from "sharp";
import yazl from "yazl";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { makeWebToken, readWebToken } from "../src/media/webToken.js";
import { parseRange } from "../src/media/serveFile.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;

beforeAll(async () => {
  t = await makeTestApp({ UPLOAD_FOLDER: "99 Appendices/Media" });
  await t.login();
});
afterAll(() => t.close());

function upload(filename: string, bytes: Buffer, type = "application/octet-stream") {
  const boundary = "----frontiertest";
  return t.app.inject({
    method: "POST",
    url: "/api/media",
    headers: { cookie: t.cookie, "content-type": `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  });
}

function zipOf(files: Record<string, string>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, text] of Object.entries(files)) zip.addBuffer(Buffer.from(text), name);
  zip.end();
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    zip.outputStream.on("data", (c: Buffer) => chunks.push(c));
    zip.outputStream.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

type Item = { path: string; kind: string; name: string; bytes: number; bundle?: boolean };
const list = async () => ((await t.get("/api/media/list")).json() as { items: Item[] }).items;

/** Not a real film: the server keeps a film's bytes as they are and serves them in parts. */
const FILM = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

describe("the Media library (stage 73)", () => {
  it("keeps a film as an unpublished upload and lists it with its kind and size", async () => {
    const res = await upload("Ships leaving.mp4", FILM, "video/mp4");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      path: "99 Appendices/Media/Ships leaving.mp4",
      embed: "![[Ships leaving.mp4]]",
      kind: "video",
    });
    expect(await list()).toContainEqual(
      expect.objectContaining({
        path: "99 Appendices/Media/Ships leaving.mp4",
        kind: "video",
        bytes: 1000,
        unpublished: true,
      }),
    );
  });

  it("serves a film whole and in parts, so it can seek", async () => {
    const url = `/api/media/file?path=${encodeURIComponent("99 Appendices/Media/Ships leaving.mp4")}`;
    const whole = await t.app.inject({ method: "GET", url, headers: { cookie: t.cookie } });
    expect(whole.statusCode).toBe(200);
    expect(whole.headers["content-type"]).toBe("video/mp4");
    expect(whole.headers["accept-ranges"]).toBe("bytes");
    expect(whole.rawPayload.equals(FILM)).toBe(true);
    const part = await t.app.inject({
      method: "GET",
      url,
      headers: { cookie: t.cookie, range: "bytes=100-199" },
    });
    expect(part.statusCode).toBe(206);
    expect(part.headers["content-range"]).toBe("bytes 100-199/1000");
    expect(part.rawPayload.equals(FILM.subarray(100, 200))).toBe(true);
  });

  const glb = (json: object, cut = 0) => {
    const text = Buffer.from(JSON.stringify(json).padEnd(400));
    const head = Buffer.alloc(20);
    head.write("glTF", 0, "latin1");
    head.writeUInt32LE(2, 4);
    head.writeUInt32LE(20 + text.length, 8);
    head.writeUInt32LE(text.length, 12);
    head.writeUInt32LE(0x4e4f534a, 16);
    const whole = Buffer.concat([head, text]);
    return whole.subarray(0, whole.length - cut);
  };

  it("keeps a 3D model, and the still picture a browser takes of it (stage 78)", async () => {
    const res = await upload(
      "Menti Elder.glb",
      glb({ asset: { version: "2.0" }, extensionsRequired: ["EXT_texture_webp"] }),
    );
    expect(res.statusCode, res.body).toBe(200);
    const path = "99 Appendices/Media/Menti Elder.glb";
    expect(res.json()).toEqual({ path, embed: "![[Menti Elder.glb]]", kind: "model" });
    const file = await t.get(`/api/media/file?path=${encodeURIComponent(path)}`);
    expect(file.headers["content-type"]).toBe("model/gltf-binary");

    const still = `/api/media/still?path=${encodeURIComponent(path)}`;
    expect((await t.get(still)).statusCode).toBe(404);
    const send = (bytes: Buffer, to = still) => {
      const mark = "----still";
      return t.app.inject({
        method: "POST",
        url: to,
        headers: { cookie: t.cookie, "content-type": `multipart/form-data; boundary=${mark}` },
        payload: Buffer.concat([
          Buffer.from(
            `--${mark}\r\nContent-Disposition: form-data; name="file"; filename="still"\r\n\r\n`,
          ),
          bytes,
          Buffer.from(`\r\n--${mark}--\r\n`),
        ]),
      });
    };
    expect((await send(Buffer.from("<svg onload=x>"))).statusCode).toBe(400);
    const png = await sharp({
      create: { width: 900, height: 900, channels: 4, background: "#000" },
    })
      .png()
      .toBuffer();
    expect((await send(png)).statusCode).toBe(200);
    const kept = await t.get(still);
    expect(kept.headers["content-type"]).toBe("image/webp");
    expect((await sharp(kept.rawPayload).metadata()).width).toBe(640);
    expect(await list()).toContainEqual(
      expect.objectContaining({ path, kind: "model", still: expect.any(String) }),
    );
    const film = encodeURIComponent("99 Appendices/Media/Ships leaving.mp4");
    expect((await send(png, `/api/media/still?path=${film}`)).statusCode).toBe(404);
  });

  it("refuses a model the player could not open, and says why", async () => {
    const why = async (bytes: Buffer) => {
      const res = await upload("Bad.glb", bytes);
      expect(res.statusCode).toBe(400);
      return res.json().error.message as string;
    };
    expect(await why(Buffer.from("not a model at all, only text"))).toMatch(/not a whole \.glb/);
    expect(await why(glb({}, 100))).toMatch(/not a whole \.glb/);
    expect(await why(glb({ extensionsRequired: ["KHR_draco_mesh_compression"] }))).toMatch(
      /Draco compression/,
    );
    expect(await why(glb({ images: [{ uri: "skin.png" }] }))).toMatch(/other files/);
  });

  it("refuses a file it does not keep", async () => {
    const res = await upload("notes.docx", Buffer.from("x"));
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toMatch(/does not keep/);
  });

  it("unpacks a page's .zip into a bundle and lists only its front page", async () => {
    const zip = await zipOf({
      "Tide clock/index.html": '<script src="js/app.js"></script>',
      "Tide clock/js/app.js": "document.title = 'tides'",
      "Tide clock/img/wave.png": "not really a picture",
      "__MACOSX/._index.html": "junk",
    });
    const res = await upload("Tide clock.zip", zip, "application/zip");
    expect(res.statusCode, res.body).toBe(200);
    const page = "99 Appendices/Media/Tide clock.site/Tide clock.html";
    expect(res.json()).toEqual({ path: page, embed: "![[Tide clock.html]]", kind: "web" });
    const items = await list();
    expect(items.filter((i) => i.path.includes(".site/"))).toEqual([
      expect.objectContaining({ path: page, kind: "web", name: "Tide clock", bundle: true }),
    ]);
    const kept = t.services.drafts.list().map((d) => d.path);
    expect(kept).toContain("99 Appendices/Media/Tide clock.site/js/app.js");
    expect(kept.some((p) => p.includes("__MACOSX"))).toBe(false);
  });

  it("serves a page's files sandboxed, only at its own address", async () => {
    const page = "99 Appendices/Media/Tide clock.site/Tide clock.html";
    const link = await t.post("/api/media/web-link", { path: page });
    expect(link.statusCode, link.body).toBe(200);
    const url = link.json().url as string;
    expect(url).toMatch(/^\/api\/web\/[^/]+\/Tide%20clock\.html$/);
    // No cookie: the page's own requests never carry one.
    const front = await t.app.inject({ method: "GET", url });
    expect(front.statusCode, front.body).toBe(200);
    expect(front.headers["content-type"]).toMatch(/text\/html/);
    const policy = String(front.headers["content-security-policy"]);
    expect(policy).toMatch(/^sandbox allow-scripts allow-pointer-lock;/);
    expect(policy).not.toMatch(/allow-same-origin/);
    expect(policy).toMatch(/default-src \S+\/api\/web\/[^/]+\/ /);
    const base = url.slice(0, url.lastIndexOf("/") + 1);
    const script = await t.app.inject({ method: "GET", url: base + "js/app.js" });
    expect(script.statusCode).toBe(200);
    expect(script.body).toBe("document.title = 'tides'");
    // Nothing outside its folder, however the address climbs.
    for (const away of ["../Ships%20leaving.mp4", "..%2FShips%20leaving.mp4"]) {
      const out = await t.app.inject({ method: "GET", url: base + away });
      expect(out.statusCode).toBe(404);
    }
    // A token changed by hand is refused.
    const forged = url.replace(/\/api\/web\/([^.]+)\.([^/]+)\//, "/api/web/$1.x$2/");
    expect((await t.app.inject({ method: "GET", url: forged })).statusCode).toBe(404);
  });

  it("deletes a bundle with every file of its folder", async () => {
    const page = "99 Appendices/Media/Tide clock.site/Tide clock.html";
    const res = await t.del(`/api/images?path=${encodeURIComponent(page)}`);
    expect(res.json()).toEqual({ gone: "now" });
    expect(t.services.drafts.list().some((d) => d.path.includes(".site/"))).toBe(false);
  });

  it("tags and playlists are library files", async () => {
    const tags = await t.get("/api/library-files/media-tags");
    expect(tags.statusCode, tags.body).toBe(200);
    expect(tags.json().file).toEqual({ version: 1, files: [] });
    const lists = await t.get("/api/library-files/playlists");
    expect(lists.json().file).toEqual({ version: 1, playlists: [] });
  });
});

describe("web page tokens and ranges", () => {
  const key = Buffer.alloc(32, 7);
  it("reads back what it signed until it runs out", () => {
    const token = makeWebToken(key, { p: "p1", s: "a.html", f: false, u: null }, 0);
    expect(readWebToken(key, token, 1000)).toMatchObject({ p: "p1", s: "a.html" });
    expect(readWebToken(key, token, 13 * 3600 * 1000)).toBeNull();
    expect(readWebToken(Buffer.alloc(32, 8), token, 1000)).toBeNull();
  });
  it("parses one byte range", () => {
    expect(parseRange("bytes=0-", 10)).toEqual({ start: 0, end: 9 });
    expect(parseRange("bytes=-3", 10)).toEqual({ start: 7, end: 9 });
    expect(parseRange("bytes=5-100", 10)).toEqual({ start: 5, end: 9 });
    expect(parseRange("bytes=20-", 10)).toBe("unsatisfiable");
    expect(parseRange("bytes=0-1,4-5", 10)).toBeNull();
  });
});
