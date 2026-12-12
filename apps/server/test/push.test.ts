import { afterEach, describe, expect, it } from "vitest";
import type { Readable } from "node:stream";
import { preview, type PushSender } from "../src/push/push.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t.close());

const KEY = "sk-or-test-key-1234";
const NIRANI = "04 Inhabitants/Nirani.md";
const NOTES = {
  [NIRANI]: "# Nirani\n\nThe Nirani keep time by the pulse of the deep currents.\n",
};
const SUB = {
  endpoint: "https://web.push.apple.com/QGuQyavXutnMH",
  keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA", auth: "tBHItJI5svbpez7KI4CCXg" },
  label: "iPhone · Home Screen app",
};

/** Stands in for the push services: what was sent, answered with `status`. */
function fakeSender(status = 201) {
  const sent: { endpoint: string; payload: Record<string, string>; subject: string }[] = [];
  const sender: PushSender = async (to, payload, vapid) => {
    sent.push({ endpoint: to.endpoint, payload: JSON.parse(payload), subject: vapid.subject });
    return status;
  };
  return { sent, sender };
}

/** Stands in for OpenRouter; each character answer waits for `gate` when one is given. */
function provider(gate?: Promise<void>) {
  const fake: typeof fetch = async (input, init) => {
    if (String(input).endsWith("/models")) return Response.json({ data: [] });
    const body = JSON.parse(String(init?.body));
    if (gate) await gate;
    const answer = {
      lines: [
        { text: "We count the beats through the stone.", sources: [], quotes: [] },
        { text: "Nobody writes them down.", sources: [], quotes: [] },
      ],
    };
    if (!body.stream) {
      return Response.json({
        choices: [{ message: { content: JSON.stringify(answer) } }],
        usage: { prompt_tokens: 9, completion_tokens: 9, cost: 0.001 },
      });
    }
    const chunk = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
    return new Response(
      chunk({ choices: [{ delta: { content: JSON.stringify(answer) } }] }) +
        chunk({ choices: [{ delta: {} }], usage: { prompt_tokens: 9, completion_tokens: 9 } }) +
        "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  return fake;
}

async function start(gate?: Promise<void>) {
  t = await makeTestApp({}, { fetch: provider(gate), settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside(NOTES);
  await t.services.sync();
  t.keys = { openrouter: KEY };
  expect((await t.put("/api/settings/ai", { models: { conversation: "test/m" } })).statusCode).toBe(
    200,
  );
  const approved = await t.post("/api/characters/approve", {
    path: NIRANI,
    traits: [{ kind: "voice", text: "Speaks slowly.", sources: [], quotes: [] }],
    moment: { words: "", year: null },
  });
  expect(approved.statusCode, approved.body).toBe(200);
}

/** Says something on the stream, reading it as it comes: `whileWriting` runs once the run is known. */
async function sayStreaming(whileWriting: (run: string) => Promise<void>) {
  const res = await t.app.inject({
    method: "POST",
    url: "/api/characters/say/stream",
    headers: t.base(),
    payload: { path: NIRANI, message: "How do you keep time?" },
    payloadAsStream: true,
  });
  const stream = res.stream() as Readable;
  let text = "";
  let run: string | null = null;
  for await (const chunk of stream) {
    text += String(chunk);
    const found = /event: run\ndata: (\{.*?\})\n/.exec(text);
    if (found && run === null) {
      run = (JSON.parse(found[1]!) as { run: string }).run;
      await whileWriting(run);
    }
  }
  return { run: run!, text };
}

describe("notification devices (stage 69)", () => {
  it("keeps one key, adds a browser once, never shows its address, and changes or removes it", async () => {
    await start();
    const first = (await t.get("/api/push")).json();
    expect(first.key).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    expect(first.devices).toEqual([]);
    expect((await t.get("/api/push")).json().key).toBe(first.key);

    const added = await t.post("/api/push/devices", SUB);
    expect(added.statusCode, added.body).toBe(200);
    const device = added.json().device;
    expect(device).toMatchObject({ label: SUB.label, replies: true, showText: true });
    expect(JSON.stringify(device)).not.toContain("apple");
    // The same browser again is the same device.
    expect((await t.post("/api/push/devices", SUB)).json().device.id).toBe(device.id);
    expect((await t.get("/api/push")).json().devices).toHaveLength(1);
    // Only a push service on https.
    expect(
      (await t.post("/api/push/devices", { ...SUB, endpoint: "http://127.0.0.1/x" })).statusCode,
    ).toBe(400);

    const patched = await t.app.inject({
      method: "PATCH",
      url: `/api/push/devices/${device.id}`,
      headers: t.base(),
      payload: { showText: false },
    });
    expect(patched.json().device).toMatchObject({ replies: true, showText: false });
    expect((await t.del(`/api/push/devices/${device.id}`)).statusCode).toBe(200);
    expect((await t.get("/api/push")).json().devices).toEqual([]);
  });

  it("sends a test, and forgets a device its push service says is gone", async () => {
    await start();
    const ok = fakeSender();
    t.server.push.sender = ok.sender;
    const id = (await t.post("/api/push/devices", SUB)).json().device.id as string;
    expect((await t.post(`/api/push/devices/${id}/test`)).statusCode).toBe(200);
    expect(ok.sent[0]).toMatchObject({
      endpoint: SUB.endpoint,
      payload: { title: "Frontier", tag: "test" },
    });

    t.server.push.sender = fakeSender(410).sender;
    expect((await t.post(`/api/push/devices/${id}/test`)).statusCode).toBe(502);
    expect((await t.get("/api/push")).json().devices).toEqual([]);
  });
});

describe("telling the author a character answered (stage 69)", () => {
  it("sends a notification when the page said it was hidden, and the run can be read after", async () => {
    let open!: () => void;
    await start(new Promise<void>((r) => (open = r)));
    const out = fakeSender();
    t.server.push.sender = out.sender;
    await t.post("/api/push/devices", SUB);

    const { run, text } = await sayStreaming(async (run) => {
      expect((await t.post(`/api/characters/runs/${run}/seen`, { away: true })).statusCode).toBe(
        200,
      );
      open();
    });
    expect(text).toContain("event: done");
    await t.server.push.vapid();
    await new Promise((r) => setTimeout(r, 50));
    expect(out.sent).toHaveLength(1);
    const { payload } = out.sent[0]!;
    expect(payload.title).toBe("Nirani answered");
    expect(payload.body).toBe("We count the beats through the stone. Nobody writes them down.");
    const talk = (await t.get(`/api/characters/talks?path=${encodeURIComponent(NIRANI)}`)).json()
      .talks[0].id as string;
    expect(payload.url).toMatch(
      new RegExp(`^/p/[^/]+/talk/04%20Inhabitants/Nirani\\.md\\?talk=${talk}$`),
    );
    expect(payload.tag).toBe(`talk-${talk}`);

    // A page whose stream was cut reads the answer by its run.
    const read = (await t.get(`/api/characters/runs/${run}`)).json();
    expect(read.event).toBe("done");
    expect(read.data.talk.id).toBe(talk);
  });

  it("sends nothing while the author is looking, and hides the words when asked", async () => {
    await start();
    const out = fakeSender();
    t.server.push.sender = out.sender;
    const id = (await t.post("/api/push/devices", SUB)).json().device.id as string;
    await sayStreaming(async () => undefined);
    await new Promise((r) => setTimeout(r, 50));
    expect(out.sent).toHaveLength(0);

    await t.app.inject({
      method: "PATCH",
      url: `/api/push/devices/${id}`,
      headers: t.base(),
      payload: { showText: false },
    });
    await sayStreaming(async (run) => {
      await t.post(`/api/characters/runs/${run}/seen`, { away: true });
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(out.sent.at(-1)?.payload.body).toBe("Tap to read the reply.");
  });
});

describe("preview", () => {
  it("keeps short text whole and cuts long text at a word", () => {
    expect(preview(["One.", "Two."])).toBe("One. Two.");
    const long = preview(["word ".repeat(80)], 50);
    expect(long.endsWith("…")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(51);
    expect(long).not.toContain("wor…");
  });
});
