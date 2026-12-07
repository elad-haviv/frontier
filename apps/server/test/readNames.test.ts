/**
 * Read names (stage 40): a map's picture sent once to the model chosen for extraction, which reads
 * its lettering; refused when that model does not read pictures; logged like every AI call.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeAdapter } from "../src/ai/providers/index.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t.close());

const KEY = "sk-or-good-0002";
const IMAGE = "99 Appendices/Images/map one.png";
type Sent = { url: URL; body: Record<string, unknown> | null };

function openRouter() {
  const sent: Sent[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    sent.push({ url, body });
    if (url.pathname.endsWith("/models")) {
      return Response.json({
        data: [
          {
            id: "test/eyes",
            name: "Test eyes",
            pricing: { prompt: "0.000001", completion: "0.000002" },
            supported_parameters: ["structured_outputs"],
            architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
          },
          {
            id: "test/blind",
            name: "Test blind",
            pricing: { prompt: "0.000001", completion: "0.000002" },
            supported_parameters: ["structured_outputs"],
            architecture: { input_modalities: ["text"], output_modalities: ["text"] },
          },
        ],
      });
    }
    if (url.pathname.endsWith("/key")) return Response.json({ data: {} });
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              names: [
                { text: " Mt. Corran ", x: 0.77, y: 0.3 },
                { text: "Lough Ama", x: 1.4, y: 0.45 },
                { text: "  ", x: 0.1, y: 0.1 },
              ],
            }),
          },
        },
      ],
      usage: { prompt_tokens: 1200, completion_tokens: 40, cost: 0.02 },
    });
  };
  return { fake, sent };
}

async function start() {
  const p = openRouter();
  t = await makeTestApp({}, { fetch: p.fake, settleMs: 0 });
  await t.login();
  t.keys = { openrouter: KEY };
  const made = await t.post("/api/maps", { title: "Greywater", kind: "flat", image: IMAGE });
  expect(made.statusCode, made.body).toBe(200);
  return { ...p, id: made.json().id as string };
}

const logLines = () => {
  const dir = join(t.services.config.dataDir, "state", "ai-log");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) =>
    readFileSync(join(dir, f), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>),
  );
};

describe("reading a map picture's lettering", () => {
  it("sends the picture once, as a picture, and gives back the names where they sit", async () => {
    const { id, sent } = await start();
    await t.put("/api/settings/ai", { models: { extraction: "openrouter:test/eyes" } });
    expect((await t.get(`/api/maps/${id}/read-names`)).json()).toEqual({
      ready: true,
      pictures: true,
    });
    const res = await t.post(`/api/maps/${id}/read-names`, { image: IMAGE });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      names: [
        { text: "Mt. Corran", x: 0.77, y: 0.3 },
        { text: "Lough Ama", x: 1, y: 0.45 },
      ],
    });
    const asked = sent.filter((s) => s.url.pathname.endsWith("/chat/completions"));
    expect(asked).toHaveLength(1);
    const user = (asked[0]!.body!.messages as { role: string; content: unknown }[])[1]!;
    expect(user.content).toEqual([
      { type: "text", text: "Read the lettering on this map." },
      { type: "image_url", image_url: { url: expect.stringMatching(/^data:image\/jpeg;base64,/) } },
    ]);
    expect(logLines()).toEqual([
      expect.objectContaining({ task: "extraction", model: "openrouter:test/eyes", ok: true }),
    ]);
  });

  it("is refused, with nothing sent, when the model does not read pictures", async () => {
    const { id, sent } = await start();
    await t.put("/api/settings/ai", { models: { extraction: "openrouter:test/blind" } });
    expect((await t.get(`/api/maps/${id}/read-names`)).json()).toEqual({
      ready: true,
      pictures: false,
    });
    const res = await t.post(`/api/maps/${id}/read-names`, { image: IMAGE });
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatch(/does not read pictures/);
    expect(sent.some((s) => s.url.pathname.endsWith("/chat/completions"))).toBe(false);
  });

  it("says when no model is chosen, and reads only images of the library", async () => {
    const { id } = await start();
    expect((await t.get(`/api/maps/${id}/read-names`)).json()).toMatchObject({ ready: false });
    expect((await t.post(`/api/maps/${id}/read-names`, { image: IMAGE })).statusCode).toBe(409);
    await t.put("/api/settings/ai", { models: { extraction: "openrouter:test/eyes" } });
    const bad = await t.post(`/api/maps/${id}/read-names`, { image: "02 People/Mira.md" });
    expect(bad.statusCode).toBe(404);
  });
});

describe("a picture in a message, in each provider's own form", () => {
  const picture = { mime: "image/jpeg", data: "AAAA" };
  async function bodyFor(kind: "anthropic" | "google" | "openai") {
    let body: Record<string, unknown> = {};
    const fake: typeof fetch = async (_input, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (kind === "anthropic") {
        return Response.json({
          type: "message",
          content: [{ type: "text", text: "{}" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        });
      }
      if (kind === "google") {
        return Response.json({
          candidates: [{ content: { parts: [{ text: "{}" }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
        });
      }
      return Response.json({ choices: [{ message: { content: "{}" } }], usage: {} });
    };
    const adapter = makeAdapter({ kind, baseUrl: "https://x.test", key: "k", fetch: fake });
    await adapter.complete({
      model: "m",
      system: "s",
      messages: [{ role: "user", content: "Read it.", images: [picture] }],
      signal: AbortSignal.timeout(5000),
    });
    return body;
  }

  it("is a base64 image block for Anthropic, inline data for Google, an image URL for the rest", async () => {
    const ant = (await bodyFor("anthropic")).messages as { content: unknown }[];
    expect(ant[0]!.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } },
      { type: "text", text: "Read it." },
    ]);
    const goo = (await bodyFor("google")).contents as { parts: unknown }[];
    expect(goo[0]!.parts).toEqual([
      { inlineData: { mimeType: "image/jpeg", data: "AAAA" } },
      { text: "Read it." },
    ]);
    const oai = (await bodyFor("openai")).messages as { content: unknown }[];
    expect(oai[1]!.content).toEqual([
      { type: "text", text: "Read it." },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } },
    ]);
  });
});
