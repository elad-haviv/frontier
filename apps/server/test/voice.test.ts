/**
 * Stage 66: talking out loud with a character. The server starts the call (a token for the
 * provider, made from the person's own key, and the character's instructions), answers look-ups,
 * saves each exchange checked against the entries, and logs the call's cost.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AI_KEYS_HEADER, type DeviceKeys, encodeDeviceKeys } from "@frontier/schema";
import { addMember, addPerson, type Client, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
let base: string;

const NIRANI = "04 Inhabitants/Nirani.md";
const NOTES: Record<string, string> = {
  [NIRANI]:
    "# Nirani\n\nThe Nirani keep time by the pulse of the deep currents, which they call [[Vaakh]].\n",
  "01 Universe/Vaakh.md": "# Vaakh\n\nVaakh is counted in slow beats under the ice.\n",
};
const MODEL = "test/talker";
const GOOGLE_KEY = "AIza-google-key-123456";
const OPENAI_KEY = "sk-openai-key-1234567";

/** What the stand-in providers were sent. */
const sent: { url: string; auth: string; body: string }[] = [];

const fake: typeof fetch = async (input, init) => {
  const url = String(input);
  const path = new URL(url).pathname;
  const headers = new Headers(init?.headers);
  const auth = headers.get("authorization") ?? headers.get("x-goog-api-key") ?? "";
  const body = typeof init?.body === "string" ? init.body : "";
  sent.push({ url, auth, body });
  if (auth.includes("WRONG")) {
    return Response.json({ error: { message: `Bad key ${auth}` } }, { status: 401 });
  }
  if (path.endsWith("/models")) return Response.json({ data: [] });
  if (path.endsWith("/auth_tokens")) return Response.json({ name: "auth_tokens/one-use" });
  if (path.endsWith("/voices")) {
    return Response.json({
      voices: [
        { id: "Puck", displayName: "Puck", type: "prebuilt" },
        { id: "Charon", displayName: "Charon", type: "prebuilt" },
        { id: "Brandnew", displayName: "Brandnew", type: "prebuilt" },
        {
          id: "voice_mine",
          displayName: "Old sailor",
          type: "prompted",
          prompted: { description: "husky, slow" },
        },
      ],
    });
  }
  if (path.endsWith("/realtime/client_secrets")) {
    return Response.json({ value: "ek_one_use", expires_at: 2_000_000_000 });
  }
  // The text model that checks what was said: the first line rests on the entry, word for word.
  return Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({
            lines: [
              {
                text: "We keep time by the currents.",
                sources: [NIRANI],
                quotes: [{ path: NIRANI, text: "keep time by the pulse of the deep currents" }],
              },
              { text: "I dream of the warm shallows.", sources: [], quotes: [] },
            ],
          }),
        },
      },
    ],
    usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.004 },
  });
};

interface Person {
  client: Client;
  keys: DeviceKeys;
}
let owner: Person;
let reader: Person;

const as = (who: Person, method: "GET" | "POST" | "PUT", url: string, body?: unknown) =>
  t.app.inject({
    method,
    url,
    headers: {
      cookie: who.client.cookie,
      ...(Object.keys(who.keys).length > 0 ? { [AI_KEYS_HEADER]: encodeDeviceKeys(who.keys) } : {}),
    },
    ...(body === undefined ? {} : { payload: body as object }),
  });
const withKeys = (who: Person, keys: DeviceKeys): Person => ({ ...who, keys });

beforeAll(async () => {
  t = await makeTestApp({ LOGIN_ATTEMPTS: "100" }, { fetch: fake, settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
  base = `/api/p/${(await t.server.projects.all())[0]!.slug}`;
  const adminId = (await t.server.people.all())[0]!.id;
  owner = {
    client: { id: adminId, cookie: t.cookie } as Client,
    keys: { openrouter: "sk-or-owner-key-1", google: GOOGLE_KEY },
  };
  expect(
    (
      await as(owner, "PUT", "/api/settings/ai", {
        models: { conversation: MODEL, extraction: MODEL },
      })
    ).statusCode,
  ).toBe(200);
  const approved = await as(owner, "POST", `${base}/characters/approve`, {
    path: NIRANI,
    traits: [
      { kind: "voice", text: "Speaks in few words, old and weary.", sources: [], quotes: [] },
    ],
    moment: { words: "Before the Exodus", year: null },
  });
  expect(approved.statusCode, approved.body).toBe(200);
  // Saved as a version, so a reader sees the profile too.
  const un = (await as(owner, "GET", `${base}/unpublished`)).json();
  const plan = (
    await as(owner, "POST", `${base}/publish/plan`, {
      draftIds: un.drafts.map((d: { id: string }) => d.id),
      renameIds: [],
    })
  ).json();
  const done = await as(owner, "POST", `${base}/publish/confirm`, {
    planId: plan.planId,
    confirmedMergeIds: plan.merges.map((m: { id: string }) => m.id),
    message: "Profile",
  });
  expect(done.statusCode, done.body).toBe(200);
  await t.services.sync();
  const client = await addPerson(t, "Reed Reader", "reed@example.com");
  await addMember(t, (await t.server.projects.all())[0]!.id, client.id, "reader");
  reader = { client, keys: { google: "AIza-reader-key-99999" } };
});
afterAll(() => t.close());

describe("starting a call", () => {
  it("asks for a voice key when the device has only OpenRouter's", async () => {
    const res = await as(
      withKeys(owner, { openrouter: "sk-or-owner-key-1" }),
      "POST",
      `${base}/characters/voice/session`,
      { path: NIRANI },
    );
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe("ai_key_missing");
    expect(res.json().error.message).toMatch(/OpenRouter can't do live voice/);
  });

  it("gives a Google token, the instructions and a suggested voice, never the key", async () => {
    sent.length = 0;
    const res = await as(owner, "POST", `${base}/characters/voice/session`, { path: NIRANI });
    expect(res.statusCode, res.body).toBe(200);
    const s = res.json();
    expect(s.provider).toBe("google");
    expect(s.model).toBe("google:gemini-4-live");
    expect(s.token).toBe("auth_tokens/one-use");
    expect(s.url).toBe(
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained",
    );
    expect(s.instructions).toMatch(/Speak in the first person/);
    expect(s.instructions).toMatch(/keep time by the pulse of the deep currents/);
    expect(s.instructions).toMatch(/Speaks in few words, old and weary/);
    // "old" and "few words" in how they speak: an older, firm voice.
    expect(["Charon", "Orus", "Gacrux", "Algenib"]).toContain(s.voice.id);
    expect(res.body).not.toContain(GOOGLE_KEY);
    const token = sent.find((x) => x.url.endsWith("/auth_tokens"))!;
    expect(token.auth).toBe(GOOGLE_KEY);
    expect(JSON.parse(token.body).uses).toBe(1);
  });

  it("puts the whole call's setup into OpenAI's client secret", async () => {
    sent.length = 0;
    const openai = withKeys(owner, { openrouter: "sk-or-owner-key-1", openai: OPENAI_KEY });
    const res = await as(openai, "POST", `${base}/characters/voice/session`, { path: NIRANI });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().provider).toBe("openai");
    expect(res.json().url).toBe("https://api.openai.com/v1/realtime/calls");
    expect(res.json().token).toBe("ek_one_use");
    const secret = JSON.parse(sent.find((x) => x.url.endsWith("/client_secrets"))!.body);
    expect(secret.session.model).toBe("gpt-realtime-2.1");
    expect(secret.session.instructions).toMatch(/first person/);
    expect(secret.session.tools[0].name).toBe("look_up");
    expect(typeof secret.session.audio.output.voice).toBe("string");
  });

  it("uses the chosen voice model, and says which key is missing for it", async () => {
    const put = await as(owner, "PUT", "/api/settings/ai", {
      voiceModel: "openai:gpt-realtime-2.1-mini",
    });
    expect(put.statusCode).toBe(200);
    expect((await as(owner, "GET", "/api/settings")).json().ai.voiceModel).toBe(
      "openai:gpt-realtime-2.1-mini",
    );
    const res = await as(owner, "POST", `${base}/characters/voice/session`, { path: NIRANI });
    expect(res.json().error.message).toMatch(/no OpenAI key/);
    await as(owner, "PUT", "/api/settings/ai", { voiceModel: null });
  });

  it("says plainly when the provider turns the key away", async () => {
    const res = await as(
      withKeys(owner, { google: "AIza-WRONG-key-000" }),
      "POST",
      `${base}/characters/voice/session`,
      { path: NIRANI },
    );
    expect(res.json().error.code).toBe("ai_key_rejected");
    expect(res.body).not.toContain("AIza-WRONG-key-000");
  });

  it("lets a reader call with their own key", async () => {
    const res = await as(reader, "POST", `${base}/characters/voice/session`, { path: NIRANI });
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("voices", () => {
  it("lists Google's voices with the person's own first and Frontier's notes on known ones", async () => {
    const res = await as(owner, "GET", `${base}/characters/voices?provider=google`);
    const { voices, from } = res.json();
    expect(from).toBe("provider");
    expect(voices[0]).toMatchObject({
      id: "voice_mine",
      name: "Old sailor",
      custom: true,
      note: "husky, slow",
    });
    expect(voices.find((v: { id: string }) => v.id === "Charon").note).toMatch(/low/);
    expect(voices.find((v: { id: string }) => v.id === "Brandnew").note).toBe("");
  });

  it("uses Frontier's list for OpenAI, which has none", async () => {
    const res = await as(owner, "GET", `${base}/characters/voices?provider=openai`);
    expect(res.json().from).toBe("frontier");
    expect(res.json().voices.map((v: { id: string }) => v.id)).toContain("marin");
  });

  it("keeps the character's voice in the profile, for writers only", async () => {
    expect(
      (
        await as(reader, "PUT", `${base}/characters/voice`, {
          path: NIRANI,
          provider: "google",
          voice: "Puck",
        })
      ).statusCode,
    ).toBe(403);
    const put = await as(owner, "PUT", `${base}/characters/voice`, {
      path: NIRANI,
      provider: "google",
      voice: "Puck",
    });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json().profile.voices).toEqual({ google: "Puck" });
    const s = (
      await as(owner, "POST", `${base}/characters/voice/session`, { path: NIRANI })
    ).json();
    expect(s.voice.id).toBe("Puck");
    // Approving the profile again keeps the voice.
    const again = await as(owner, "POST", `${base}/characters/approve`, {
      path: NIRANI,
      traits: [{ kind: "voice", text: "Speaks slowly.", sources: [], quotes: [] }],
      moment: { words: "Before the Exodus", year: null },
    });
    expect(again.json().profile.voices).toEqual({ google: "Puck" });
  });
});

describe("during and after a call", () => {
  it("remembers what the entries say about something that came up", async () => {
    const res = await as(owner, "POST", `${base}/characters/voice/look-up`, {
      path: NIRANI,
      topic: "Vaakh",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().found).toContain("01 Universe/Vaakh.md");
    expect(res.json().text).toMatch(/slow beats under the ice/);
  });

  it("saves each exchange, with the lines checked against the entries", async () => {
    const first = await as(owner, "POST", `${base}/characters/voice/turn`, {
      path: NIRANI,
      talk: null,
      said: "How do you keep time?",
      answer: "We keep time by the currents. I dream of the warm shallows.",
      cut: false,
    });
    expect(first.statusCode, first.body).toBe(200);
    const { talk, lines } = first.json();
    expect(lines).toHaveLength(1);
    expect(talk.lines[0]).toMatchObject({
      who: "author",
      text: "How do you keep time?",
      voice: true,
    });
    expect(talk.lines[1]).toMatchObject({ who: "character", voice: true });

    // Four sentences make two lines; the second has nothing behind it, the first does.
    const second = await as(owner, "POST", `${base}/characters/voice/turn`, {
      path: NIRANI,
      talk: talk.id,
      said: "Tell me more.",
      answer: "We keep time by the currents. They are slow. I dream of the warm shallows. And then",
      cut: true,
    });
    const more = second.json();
    expect(more.lines.map((l: { text: string }) => l.text)).toEqual([
      "We keep time by the currents. They are slow.",
      "I dream of the warm shallows. And then",
    ]);
    const saved = more.talk.lines.slice(-2);
    expect(saved[0]).toMatchObject({ improvised: false, sources: [NIRANI] });
    expect(saved[1]).toMatchObject({ improvised: true, cut: true });
  });

  it("marks the lines as not checked when no text model can check them", async () => {
    const google = withKeys(owner, { google: GOOGLE_KEY });
    const res = await as(google, "POST", `${base}/characters/voice/turn`, {
      path: NIRANI,
      said: "Hello?",
      answer: "I am here.",
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().lines[0]).toMatchObject({
      text: "I am here.",
      unchecked: true,
      improvised: false,
    });
  });

  it("logs the call's cost from its length", async () => {
    const res = await as(owner, "POST", `${base}/characters/voice/end`, {
      path: NIRANI,
      call: "0123456789abcdef",
      model: "google:gemini-4-live",
      seconds: 120,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().usd).toBeCloseTo(0.046, 3);
    const month = new Date().toISOString().slice(0, 7);
    const log = (await as(owner, "GET", `/api/ai/log?month=${month}`)).json();
    const call = log.calls.find((c: { task: string }) => c.task === "voice");
    expect(call).toMatchObject({ model: "google:gemini-4-live", costKind: "estimated" });
  });

  it("lets the browser reach the voice providers, and only those", async () => {
    const res = await as(owner, "GET", "/api/settings");
    const csp = String(res.headers["content-security-policy"]);
    expect(csp).toContain("wss://generativelanguage.googleapis.com");
    expect(csp).toContain("https://api.openai.com");
    expect(csp).toContain("wss://api.x.ai");
    expect(csp).not.toContain("openrouter.ai");
  });
});
