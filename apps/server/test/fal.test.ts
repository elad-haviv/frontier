/**
 * fal.ai against answers in its documented formats: the model list and prices, what is sent to
 * models with different input forms, what a picture cost, and a key checked through the server.
 */
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { KeyCheckResponse, ModelsResponse } from "@frontier/schema";
import { FalAdapter, falInput, formOf } from "../src/ai/providers/fal.js";
import { scrub } from "../src/ai/providers/scrub.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

const KEY = "0a1b2c3d-1111-2222-3333-444455556666:00112233445566778899aabbccddeeff";

let t: TestApp | null = null;
afterEach(async () => {
  await t?.close();
  t = null;
});

/** A model's OpenAPI document, with its input form behind a reference as fal writes it. */
const openapi = (properties: Record<string, unknown>) => ({
  openapi: "3.0.4",
  paths: {
    "/x/requests/{request_id}": { get: {} },
    "/x": {
      post: {
        requestBody: {
          content: { "application/json": { schema: { $ref: "#/components/schemas/XInput" } } },
        },
      },
    },
  },
  components: {
    schemas: {
      ImageSize: { type: "object", properties: { width: {}, height: {} } },
      XInput: { type: "object", properties: { prompt: { type: "string" }, ...properties } },
    },
  },
});

const RATIOS = {
  aspect_ratio: { anyOf: [{ enum: ["1:1", "3:2", "2:3"], type: "string" }, { type: "null" }] },
  num_images: { type: "integer", default: 4 },
  sync_mode: { type: "boolean" },
};
const SIZES = {
  image_size: {
    anyOf: [
      { $ref: "#/components/schemas/ImageSize" },
      { enum: ["square_hd", "landscape_4_3"], type: "string" },
    ],
  },
};

interface Sent {
  url: URL;
  auth: string | null;
  body: Record<string, unknown> | null;
}

/** Stands in for fal: two pages of models, prices, forms, and one picture per run. */
function fal(over: { run?: () => Response; pricing?: () => Response } = {}) {
  const sent: Sent[] = [];
  const png = sharp({ create: { width: 6, height: 4, channels: 3, background: "#aa7733" } })
    .png()
    .toBuffer();
  const fake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const auth = new Headers(init?.headers).get("authorization");
    sent.push({ url, auth, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.pathname === "/v1/models/pricing") {
      if (over.pricing) return over.pricing();
      if (auth !== `Key ${KEY}`) {
        return Response.json(
          { error: { type: "authorization_error", message: "Invalid key" } },
          { status: 401 },
        );
      }
      return Response.json({
        prices: url.searchParams.getAll("endpoint_id").map((id) => ({
          endpoint_id: id,
          unit_price: id.includes("mega") ? 0.012 : 0.08,
          unit: id.includes("mega") ? "megapixels" : "images",
          currency: "USD",
        })),
        has_more: false,
      });
    }
    if (url.pathname === "/v1/models" && url.searchParams.has("expand")) {
      // As fal does: with a key, an error stands where the form should be.
      const doc = auth ? { error: { code: "expansion_failed" } } : openapi(RATIOS);
      return Response.json({ models: [{ endpoint_id: "x", openapi: doc }] });
    }
    if (url.pathname === "/v1/models") {
      const second = url.searchParams.get("cursor") === "next";
      return Response.json({
        models: [
          second
            ? { endpoint_id: "acme/mega", metadata: { display_name: "Mega" } }
            : {
                endpoint_id: "fal-ai/nano-banana-2",
                metadata: { display_name: "Nano Banana 2", description: "Paints." },
              },
        ],
        has_more: !second,
        next_cursor: second ? null : "next",
      });
    }
    if (url.host === "v3.fal.media") {
      return new Response(new Uint8Array(await png), { headers: { "content-type": "image/png" } });
    }
    if (over.run) return over.run();
    return Response.json(
      { images: [{ url: `data:image/png;base64,${(await png).toString("base64")}` }] },
      { headers: { "x-fal-billable-units": "2" } },
    );
  };
  const adapter = (key = KEY) =>
    new FalAdapter({ kind: "fal", baseUrl: "https://fal.run", key, fetch: fake });
  return { fake, sent, adapter };
}

const ask = (model: string) => ({
  model,
  prompt: "A lantern.",
  aspect: "3:2" as const,
  signal: AbortSignal.timeout(5000),
});

describe("what a fal.ai model is sent", () => {
  it("asks for the shape in the way the model takes it", () => {
    expect(falInput("p", "2:3", formOf(openapi(RATIOS)))).toEqual({
      prompt: "p",
      num_images: 1,
      sync_mode: true,
      aspect_ratio: "2:3",
    });
    expect(falInput("p", "3:2", formOf(openapi(SIZES)))).toEqual({
      prompt: "p",
      image_size: { width: 1248, height: 832 },
    });
    const named = { image_size: { enum: ["square_hd", "portrait_4_3"], type: "string" } };
    expect(falInput("p", "2:3", formOf(openapi(named)))).toEqual({
      prompt: "p",
      image_size: "portrait_4_3",
    });
  });

  it("sends only the description when the form is not known", () => {
    expect(formOf({ error: { code: "expansion_failed" } })).toBeNull();
    expect(falInput("p", "3:2", null)).toEqual({ prompt: "p" });
  });
});

describe("a picture from fal.ai", () => {
  it("runs the model, reading its form without the key, and works out the cost", async () => {
    const s = fal();
    const r = await s.adapter().image(ask("acme/cost"));
    expect((await sharp(r.bytes).metadata()).format).toBe("png");
    expect(r.usage.costUsd).toBeCloseTo(0.16);
    const run = s.sent.find((x) => x.url.host === "fal.run")!;
    expect(run.url.href).toBe("https://fal.run/acme/cost");
    expect(run.auth).toBe(`Key ${KEY}`);
    expect(run.body).toMatchObject({ aspect_ratio: "3:2", num_images: 1, sync_mode: true });
    expect(s.sent.find((x) => x.url.searchParams.has("expand"))!.auth).toBeNull();
  });

  it("fetches a linked picture from fal's own addresses only, without the key", async () => {
    const link = (url: string) => () => Response.json({ images: [{ url }] });
    const ours = fal({ run: link("https://v3.fal.media/files/a.png") });
    const r = await ours.adapter().image(ask("acme/link"));
    expect(r.mime).toBe("image/png");
    // No billed units given: one picture at the price for a picture.
    expect(r.usage.costUsd).toBeCloseTo(0.08);
    expect(ours.sent.find((x) => x.url.host === "v3.fal.media")!.auth).toBeNull();

    for (const url of [
      "https://10.0.0.1/a.png",
      "http://v3.fal.media/a",
      "https://notfal.media/a",
    ]) {
      const other = fal({ run: link(url) });
      await expect(other.adapter().image(ask("acme/link"))).rejects.toThrow("could not be fetched");
      expect(other.sent.some((x) => x.url.href === url)).toBe(false);
    }
  });

  it("keeps the picture when the price cannot be had, and does not guess per megapixel", async () => {
    const down = fal({ pricing: () => new Response("", { status: 500 }) });
    expect((await down.adapter().image(ask("acme/cost"))).usage.costUsd).toBeNull();
    const mega = fal({
      run: () => Response.json({ images: [{ url: "https://v3.fal.media/a.png" }] }),
    });
    expect((await mega.adapter().image(ask("acme/mega"))).usage.costUsd).toBeNull();
  });

  it("tells the model's own words about a refusal, and a blanked picture", async () => {
    const bad = fal({
      run: () => Response.json({ detail: [{ msg: "field required" }] }, { status: 422 }),
    });
    await expect(bad.adapter().image(ask("acme/cost"))).rejects.toThrow("(422): field required");
    const blank = fal({
      run: () => Response.json({ images: [{ url: "data:," }], has_nsfw_concepts: [true] }),
    });
    await expect(blank.adapter().image(ask("acme/cost"))).rejects.toThrow("safety filter");
  });

  it("takes a key out of an error's words", () => {
    expect(scrub(`bad key ${KEY}`, null)).toBe("bad key [key]");
  });
});

describe("fal.ai through the server", () => {
  it("checks a key and lists its picture models with their prices", async () => {
    const s = fal();
    t = await makeTestApp({}, { fetch: s.fake, settleMs: 0 });
    await t.login();

    t.keys = { fal: "wrong-key-123456" };
    const no = KeyCheckResponse.parse((await t.post("/api/ai/keys/fal/check")).json());
    expect(no).toMatchObject({ ok: false, refused: true });
    const failed = ModelsResponse.parse((await t.get("/api/ai/models")).json());
    expect(failed.providers[0]).toMatchObject({ kind: "fal", ok: false });

    t.keys = { fal: KEY };
    const yes = KeyCheckResponse.parse((await t.post("/api/ai/keys/fal/check")).json());
    expect(yes).toMatchObject({ ok: true, models: 2 });

    const { models } = ModelsResponse.parse((await t.get("/api/ai/models?task=art")).json());
    expect(models.map((m) => [m.id, m.imagePrice, m.priceFrom])).toEqual([
      ["fal:acme/mega", null, null],
      ["fal:fal-ai/nano-banana-2", 0.08, "provider"],
    ]);
    expect(models[1]).toMatchObject({ recommendedFor: ["art"], checked: true });
    const text = ModelsResponse.parse((await t.get("/api/ai/models?task=conversation")).json());
    expect(text.models).toEqual([]);
  });

  it("makes a picture with a fal.ai model and logs its cost", async () => {
    const s = fal();
    t = await makeTestApp({}, { fetch: s.fake, settleMs: 0 });
    await t.login();
    t.keys = { fal: KEY };
    await t.put("/api/settings/ai", { models: { art: "fal:acme/cost" } });
    const r = (await t.post("/api/settings/ai/test", { task: "art" })).json();
    expect(r).toMatchObject({ ok: true, message: "The model made a picture." });
    expect(r.costUsd).toBeCloseTo(0.16);
  });
});
