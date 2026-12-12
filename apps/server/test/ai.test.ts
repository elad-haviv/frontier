import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EntryResponse,
  InboxResponse,
  SettingsResponse,
  UnpublishedResponse,
} from "@frontier/schema";
import { modelFor } from "../src/ai/provider.js";
import { makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
afterEach(() => t.close());

/** The key this test's "device" holds. It reaches the server only in the keys header. */
const KEY = "sk-or-test-key-1234";
const MODEL = "test/model";
/** The model as stored since stage 18: OpenRouter's, qualified. */
const QMODEL = `openrouter:${MODEL}`;
const VEL = "01 Places/Vel Aran.md";
const BODY =
  "# Vel Aran\n\nVel Aran was founded around 340 EM by [[Mira]].\nIt fell   a generation\nafter the Exodus.\n";

interface Call {
  url: string;
  auth: string | null;
  body: { model: string; messages: { role: string; content: string }[]; response_format: unknown };
}

/** Stands in for OpenRouter. Each answer is used once, the last one for every later call. */
function provider(answers: (object | "network" | number)[], cost = 0.002) {
  const calls: Call[] = [];
  const fake: typeof fetch = async (input, init) => {
    const url = String(input);
    const path = new URL(url).pathname;
    if (path.endsWith("/key")) return Response.json({ data: { label: "test" } });
    if (path.endsWith("/models")) {
      return Response.json({
        data: [
          {
            id: MODEL,
            name: "Test model",
            pricing: { prompt: "0.000001", completion: "0.000002" },
            supported_parameters: ["structured_outputs"],
          },
          { id: "other/plain", name: "No structure", pricing: {}, supported_parameters: [] },
        ],
      });
    }
    calls.push({
      url,
      auth: new Headers(init?.headers).get("authorization"),
      body: JSON.parse(String(init?.body)),
    });
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)]!;
    if (answer === "network") throw new TypeError("fetch failed");
    if (typeof answer === "number") {
      return Response.json({ error: { message: "upstream trouble" } }, { status: answer });
    }
    return Response.json({
      choices: [{ message: { content: JSON.stringify(answer) } }],
      usage: { prompt_tokens: 120, completion_tokens: 30, cost },
    });
  };
  return { fake, calls };
}

async function start(
  answers: (object | "network" | number)[],
  opts: { env?: Record<string, string>; cost?: number; setUp?: boolean; keys?: boolean } = {},
) {
  const p = provider(answers, opts.cost);
  t = await makeTestApp({ ...opts.env }, { fetch: p.fake, settleMs: 0 });
  await t.login();
  t.repo.pushFromOutside({ [VEL]: BODY });
  await t.services.sync();
  if (opts.setUp !== false) {
    const res = await t.put("/api/settings/ai", { models: { extraction: MODEL } });
    expect(res.statusCode, res.body).toBe(200);
    if (opts.keys !== false) t.keys = { openrouter: KEY };
  }
  return p;
}

const settings = async () => SettingsResponse.parse((await t.get("/api/settings")).json()).ai;
const inbox = async () => InboxResponse.parse((await t.get("/api/inbox")).json()).proposals;
const logLines = () => {
  const dir = join(t.services.config.dataDir, "state", "ai-log");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) =>
    readFileSync(join(dir, f), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
  );
};
const propose = (path = VEL) => t.post("/api/proposals/fields", { path });

const GOOD = {
  type: "place",
  time: [
    {
      what: "founded",
      when: "around 340 EM",
      quote: "Vel Aran was founded around 340 EM by [[Mira]].",
    },
    // The quote runs over a line break and extra spaces in the entry.
    {
      what: "ended",
      when: "a generation after the Exodus",
      quote: "It fell a generation after the Exodus.",
    },
    { what: "born", when: "long ago", quote: "A sentence the entry does not contain." },
    { what: "conquered", when: "later", quote: "Vel Aran was founded around 340 EM by [[Mira]]." },
  ],
};

describe("settings and the device's key", () => {
  it("never stores a key, never sends one back, and keeps the choices", async () => {
    await start([{ reply: "ok" }], { setUp: false });
    expect(await settings()).toMatchObject({ proposeOnPublish: false, spentUsd: 0 });
    // A key in a request is used for it and forgotten: settings hold only the choices.
    t.keys = { openrouter: KEY };
    await t.put("/api/settings/ai", { models: { extraction: MODEL }, artStyle: "Charcoal." });
    const body = (await t.get("/api/settings")).body;
    expect(body).not.toContain("sk-or-test-key");
    for (const gone of [
      "keySet",
      "keyFrom",
      "keyLast4",
      "providers",
      "canStoreKey",
      "monthlyCap",
    ]) {
      expect(body).not.toContain(gone);
    }
    const stored = readFileSync(join(t.services.config.dataDir, "state", "settings.json"), "utf8");
    expect(stored).not.toContain("sk-or-test-key");
    // Passwords are the people store's, never the settings file's.
    expect(JSON.parse(stored).passwordHash).toBe("");
    expect((await settings()).models.extraction).toBe(QMODEL);
  });

  it("does not read keys from the server's environment", async () => {
    const p = provider([{ reply: "ok" }]);
    t = await makeTestApp(
      {
        OPENROUTER_API_KEY: "sk-or-from-env-9876",
        ANTHROPIC_API_KEY: "sk-ant-from-env-9876",
        SECRETS_KEY: Buffer.alloc(32, 3).toString("base64"),
      },
      { fetch: p.fake, settleMs: 0 },
    );
    await t.login();
    await t.put("/api/settings/ai", { models: { extraction: MODEL } });
    const test = await t.post("/api/settings/ai/test");
    expect(test.statusCode).toBe(409);
    expect(test.json().error).toMatchObject({ code: "ai_key_missing", provider: "openrouter" });
    expect(p.calls).toHaveLength(0);
    // With the key in the request it works, and the call carries that key.
    t.keys = { openrouter: KEY };
    expect((await t.post("/api/settings/ai/test")).json()).toMatchObject({
      ok: true,
      costUsd: 0.002,
    });
    expect(p.calls[0]!.auth).toBe(`Bearer ${KEY}`);
  });

  it("checks the key a request carries, and stores nothing whatever the answer", async () => {
    await start([{ reply: "ok" }], { setUp: false });
    const before = readFileSync(join(t.services.config.dataDir, "state", "settings.json"), "utf8");
    // No key in the request: the answer is the typed error the web app asks for a key with.
    const none = await t.post("/api/ai/keys/openrouter/check");
    expect(none.statusCode).toBe(409);
    expect(none.json().error).toMatchObject({ code: "ai_key_missing", provider: "openrouter" });
    expect((await t.post("/api/ai/keys/nobody/check")).statusCode).toBe(404);
    t.keys = { openrouter: KEY };
    expect((await t.post("/api/ai/keys/openrouter/check")).json()).toEqual({
      ok: true,
      refused: false,
      message: "The key works: 2 models listed.",
      models: 2,
    });
    expect(readFileSync(join(t.services.config.dataDir, "state", "settings.json"), "utf8")).toBe(
      before,
    );
  });

  it("lists the models with prices per million tokens and what each task can use", async () => {
    await start([{ reply: "ok" }]);
    const listed = (await t.get("/api/ai/models")).json();
    expect(listed.models).toEqual([
      expect.objectContaining({
        id: "openrouter:other/plain",
        name: "No structure",
        promptPrice: null,
        // The stand-in list says nothing of pictures.
        suits: { extraction: "no", conversation: "no", characters: "no", art: "unknown" },
      }),
      expect.objectContaining({
        id: QMODEL,
        model: MODEL,
        name: "Test model",
        provider: "openrouter",
        promptPrice: 1,
        completionPrice: 2,
        priceFrom: "provider",
        costReported: true,
        suits: { extraction: "yes", conversation: "yes", characters: "yes", art: "unknown" },
      }),
    ]);
    expect(listed.providers).toEqual([
      { id: "openrouter", kind: "openrouter", name: "OpenRouter", ok: true, error: null, count: 2 },
    ]);
    // Searched and cut to a task on the server.
    const found = (await t.get("/api/ai/models?q=test&task=extraction")).json();
    expect(found.models.map((m: { id: string }) => m.id)).toEqual([QMODEL]);
  });
});

describe("calling the provider", () => {
  it("asks for a key first when the device has none, then for a model", async () => {
    const p = await start([GOOD], { setUp: false });
    // No key and no model: the key comes first, since a model cannot be tried without one.
    let res = await propose();
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatchObject({
      code: "ai_key_missing",
      provider: "openrouter",
      message: "No key on this device for OpenRouter. Add one under AI keys.",
      href: "/settings/device/ai-keys",
    });
    // A key but no model: the model is what is missing.
    t.keys = { openrouter: KEY };
    res = await propose();
    expect(res.json().error).toMatchObject({
      code: "ai_off",
      href: "/settings/you/ai-models/extraction",
    });
    // A model from a provider this device has no key for.
    await t.put("/api/settings/ai", { models: { extraction: "anthropic:claude-x" } });
    res = await propose();
    expect(res.json().error).toMatchObject({ code: "ai_key_missing", provider: "anthropic" });
    expect(p.calls).toHaveLength(0);
    expect(logLines()).toEqual([]);
  });

  it("writes one log line per call and counts the spending", async () => {
    const p = await start([GOOD]);
    expect((await propose()).statusCode).toBe(200);
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0]!.body.model).toBe(MODEL);
    expect(p.calls[0]!.body.response_format).toMatchObject({ type: "json_schema" });
    // The text sent is the published body, and the schema's names are in the instructions.
    expect(p.calls[0]!.body.messages[1]!.content).toContain("Vel Aran was founded around 340 EM");
    expect(p.calls[0]!.body.messages[0]!.content).toContain("founded");
    expect(logLines()).toEqual([
      expect.objectContaining({
        task: "extraction",
        model: QMODEL,
        provider: "openrouter",
        costKind: "reported",
        promptTokens: 120,
        completionTokens: 30,
        costUsd: 0.002,
        entry: VEL,
        ok: true,
      }),
    ]);
    expect((await settings()).spentUsd).toBe(0.002);
    const log = (await t.get("/api/ai/log")).json();
    expect(log.totalUsd).toBe(0.002);
    expect(log.calls).toHaveLength(1);
  });

  it("still logs a call under its person when the client leaves before the answer comes", async () => {
    // The request's holder is emptied when the client goes; the call, already on its way, is
    // still that person's and is priced by their settings.
    const p = provider([GOOD]);
    let reached!: () => void;
    let release!: () => void;
    const inCall = new Promise<void>((r) => (reached = r));
    const gate = new Promise<void>((r) => (release = r));
    const slow: typeof fetch = async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (!path.endsWith("/key") && !path.endsWith("/models")) {
        reached();
        await gate;
      }
      return p.fake(input, init);
    };
    t = await makeTestApp({}, { fetch: slow, settleMs: 0 });
    await t.login();
    t.repo.pushFromOutside({ [VEL]: BODY });
    await t.services.sync();
    expect((await t.put("/api/settings/ai", { models: { extraction: MODEL } })).statusCode).toBe(
      200,
    );
    t.keys = { openrouter: KEY };
    await t.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (t.app.server.address() as AddressInfo).port;
    const req = request({
      port,
      host: "127.0.0.1",
      method: "POST",
      path: "/api/proposals/fields",
      headers: { ...t.base(), "content-type": "application/json" },
    });
    req.on("error", () => undefined);
    req.end(JSON.stringify({ path: VEL }));
    await inCall;
    req.destroy();
    await new Promise((r) => setTimeout(r, 300));
    release();
    await vi.waitFor(() => expect(logLines()).toHaveLength(1));
    const me = (await t.services.server.people.all())[0]!;
    expect(logLines()[0]).toMatchObject({ task: "extraction", person: me.id });
  });

  it("has no spending cap: calls go on however much has been spent", async () => {
    const p = await start([GOOD], { cost: 6 });
    expect((await propose()).statusCode).toBe(200);
    t.repo.pushFromOutside({ "01 Places/Second.md": "# Second\n\nFounded in the dry year.\n" });
    await t.services.sync();
    expect((await propose("01 Places/Second.md")).statusCode).toBe(200);
    expect(p.calls).toHaveLength(2);
    expect((await settings()).spentUsd).toBe(12);
    expect((await t.get("/api/ai/log")).json()).not.toHaveProperty("capUsd");
  });

  it("tries once more after a network error or a 5xx answer, and logs both attempts", async () => {
    const p = await start(["network", GOOD]);
    expect((await propose()).statusCode).toBe(200);
    expect(p.calls).toHaveLength(2);
    expect(logLines().map((l) => l.ok)).toEqual([false, true]);

    await t.close();
    const q = await start([503, 503]);
    // Each failure is written to the server's log too, with the task, model and what was said.
    const warned: object[] = [];
    t.services.ai.logFailuresTo({ warn: (details) => warned.push(details) });
    const res = await propose();
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe("ai_failed");
    expect(res.json().error.message).toContain("upstream trouble");
    expect(q.calls).toHaveLength(2);
    expect(warned).toHaveLength(2);
    expect(warned[0]).toMatchObject({
      task: "extraction",
      model: QMODEL,
      error: expect.stringContaining("upstream trouble"),
    });
  });

  it("does not retry a refused call or an answer in the wrong form", async () => {
    const p = await start([400]);
    expect((await propose()).json().error.code).toBe("ai_failed");
    expect(p.calls).toHaveLength(1);

    await t.close();
    const q = await start([{ unexpected: true }]);
    const res = await propose();
    expect(res.json().error.code).toBe("ai_bad_answer");
    expect(q.calls).toHaveLength(1);
    expect(await inbox()).toEqual([]);
  });
});

describe("field proposals", () => {
  it("keeps only items with a sentence found in the entry and a known name", async () => {
    await start([GOOD]);
    expect((await propose()).json()).toEqual({ made: 3 });
    const [p] = await inbox();
    expect(p!.path).toBe(VEL);
    expect(p!.operations.map((o) => o.operation)).toEqual([
      expect.objectContaining({
        op: "add_time",
        what: "founded",
        when: "around 340 EM",
        model: QMODEL,
      }),
      expect.objectContaining({
        op: "add_time",
        what: "ended",
        when: "a generation after the Exodus",
      }),
      expect.objectContaining({ op: "set_type", type: "place" }),
    ]);
    expect(p!.operations.every((o) => o.applies)).toBe(true);
    expect((await t.get("/api/status")).json().inbox.operations).toBe(3);
  });

  it("does not ask the model twice for the same text, nor propose the same thing twice", async () => {
    const p = await start([GOOD]);
    await propose();
    expect((await propose()).json()).toEqual({ made: 0 });
    expect(p.calls).toHaveLength(1);
    expect((await inbox())[0]!.operations).toHaveLength(3);
  });

  it("refuses appendix files, drafts not yet published and anything that is not a note", async () => {
    const p = await start([GOOD]);
    const appendix = t.services.index.files.find(
      (f) => f.startsWith("99 Appendices/") && f.endsWith(".md"),
    )!;
    for (const path of [appendix, "01 Places/Not written.md", "notes.json"]) {
      const res = await propose(path);
      expect(res.statusCode, path).toBe(403);
    }
    expect(p.calls).toHaveLength(0);
  });

  it("accepts into a new draft, then into the same draft, changing only the fields", async () => {
    await start([GOOD]);
    await propose();
    const [p] = await inbox();
    const [founded, ended, type] = p!.operations.map((o) => o.operation.id);
    const before = (await t.get("/api/status")).json().serverDraftChanges;

    const first = await t.post(`/api/proposals/${p!.id}/operations/${founded}`, {
      decision: "accept",
    });
    expect(first.statusCode, first.body).toBe(200);
    const draftId = first.json().draftId as string;
    // The author corrects the wording before accepting the second one.
    const second = await t.post(`/api/proposals/${p!.id}/operations/${ended}`, {
      decision: "accept",
      what: "destroyed",
      when: "a generation after [[The Exodus]]",
    });
    expect(second.json().draftId).toBe(draftId);
    await t.post(`/api/proposals/${p!.id}/operations/${type}`, { decision: "accept" });
    expect(await inbox()).toEqual([]);
    expect((await t.get("/api/status")).json().serverDraftChanges).toBe(before + 3);

    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    expect(un.drafts).toHaveLength(1);
    expect(un.drafts[0]!.origins).toEqual([{ kind: "fields", ref: p!.id, model: QMODEL }]);
    expect(un.drafts[0]!.text).toBe(
      '---\ntime:\n  - what: founded\n    when: "around 340 EM"\n  - what: destroyed\n' +
        '    when: "a generation after [[The Exodus]]"\ntype: place\n---\n' +
        BODY,
    );
    // Nothing was published by accepting.
    expect(t.repo.remoteFile(VEL)).toBe(BODY);

    const plan = (await t.post("/api/publish/plan", { draftIds: [draftId], renameIds: [] })).json();
    const done = await t.post("/api/publish/confirm", {
      planId: plan.planId,
      confirmedMergeIds: [],
      message: "Date Vel Aran",
    });
    expect(done.statusCode, done.body).toBe(200);
    expect(t.repo.remoteCommit(t.repo.remoteHead()).message).toBe(
      `Date Vel Aran\n\nFrontier-Proposal: ${p!.id}\nFrontier-Model: ${QMODEL}`,
    );
  });

  it("accepts into the author's own draft and raises its revision", async () => {
    await start([GOOD]);
    await propose();
    await t.put("/api/drafts", {
      id: "authordraft1",
      path: VEL,
      kind: "edit",
      text: BODY + "\nA line of my own.\n",
      revision: 0,
    });
    const [p] = await inbox();
    const res = await t.post(
      `/api/proposals/${p!.id}/operations/${p!.operations[0]!.operation.id}`,
      {
        decision: "accept",
      },
    );
    expect(res.json().draftId).toBe("authordraft1");
    const e = EntryResponse.parse(
      (await t.get(`/api/entries?path=${encodeURIComponent(VEL)}`)).json(),
    );
    expect(e.draft).toMatchObject({ id: "authordraft1", revision: 2 });
    expect(e.text).toContain("A line of my own.");
    expect(e.fields.time).toHaveLength(1);
    // A device still holding revision 1 is told, and its text is kept as that device's copy.
    const stale = await t.put("/api/drafts", {
      id: "authordraft1",
      path: VEL,
      kind: "edit",
      text: BODY + "\nTyped meanwhile.\n",
      revision: 1,
    });
    expect(stale.statusCode).toBe(409);
    const versions = (await t.get("/api/drafts/authordraft1/versions")).json();
    expect(versions.current.text).toContain("A line of my own.");
    expect(versions.others).toMatchObject([
      { device: "unknown", text: BODY + "\nTyped meanwhile.\n" },
    ]);
    expect(t.services.status.snapshot().attention.keptCopies).toBe(1);
  });

  it("says when a proposal no longer applies, and lets it only be dismissed", async () => {
    await start([GOOD]);
    await propose();
    await t.put("/api/drafts", {
      id: "authordraft2",
      path: VEL,
      kind: "edit",
      text: "# Vel Aran\n\nIt fell a generation after the Exodus.\n",
      revision: 0,
    });
    const [p] = await inbox();
    expect(p!.operations.map((o) => o.applies)).toEqual([false, true, true]);
    const gone = p!.operations[0]!.operation.id;
    const refused = await t.post(`/api/proposals/${p!.id}/operations/${gone}`, {
      decision: "accept",
    });
    expect(refused.statusCode).toBe(403);
    await t.post(`/api/proposals/${p!.id}/operations/${gone}`, { decision: "dismiss" });
    expect((await inbox())[0]!.operations).toHaveLength(2);
  });

  it("refuses to accept into an entry marked for deletion or with unreadable dates", async () => {
    await start([GOOD]);
    await propose();
    const [p] = await inbox();
    const op = p!.operations[0]!.operation.id;
    await t.put("/api/drafts", {
      id: "deletedraft1",
      path: VEL,
      kind: "delete",
      text: "",
      revision: 0,
    });
    let res = await t.post(`/api/proposals/${p!.id}/operations/${op}`, { decision: "accept" });
    expect(res.statusCode).toBe(403);
    await t.del("/api/drafts/deletedraft1");
    await t.put("/api/drafts", {
      id: "brokendraft1",
      path: VEL,
      kind: "edit",
      text: "---\ntime: someday\n---\n" + BODY,
      revision: 0,
    });
    res = await t.post(`/api/proposals/${p!.id}/operations/${op}`, { decision: "accept" });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.message).toMatch(/dates of this entry cannot be read/);
    expect((await inbox())[0]!.operations).toHaveLength(3);
  });

  it("does not propose a rejected date again until its sentence changes", async () => {
    const reworded = {
      type: null,
      time: [{ ...GOOD.time[0]!, when: "c. 340 EM" }],
    };
    const p = await start([GOOD, reworded, GOOD]);
    await propose();
    const [first] = await inbox();
    for (const o of first!.operations) {
      await t.post(`/api/proposals/${first!.id}/operations/${o.operation.id}`, {
        decision: "reject",
      });
    }
    expect(await inbox()).toEqual([]);

    // The entry changes elsewhere, so the model is asked again; it rewords the same date.
    t.repo.pushFromOutside({ [VEL]: BODY + "\nA new closing line.\n" });
    await t.services.sync();
    expect((await propose()).json()).toEqual({ made: 0 });
    expect(p.calls).toHaveLength(2);

    // The sentence itself changes: the date may be proposed again.
    t.repo.pushFromOutside({
      [VEL]: BODY.replace("around 340 EM by [[Mira]]", "around 340 EM by [[Mira]] and her kin"),
    });
    await t.services.sync();
    const changed = {
      type: null,
      time: [
        {
          what: "founded",
          when: "around 340 EM",
          quote: "Vel Aran was founded around 340 EM by [[Mira]] and her kin.",
        },
      ],
    };
    await t.close();
    const q = await start([changed]);
    t.repo.pushFromOutside({
      [VEL]: BODY.replace("around 340 EM by [[Mira]]", "around 340 EM by [[Mira]] and her kin"),
    });
    await t.services.sync();
    expect((await propose()).json()).toEqual({ made: 1 });
    expect(q.calls).toHaveLength(1);
  });

  it("moves proposals with a published rename and drops them when the entry is deleted", async () => {
    await start([GOOD]);
    await propose();
    const res = await t.post("/api/renames", { from: VEL, to: "01 Places/Vel Aran the White.md" });
    const plan = (
      await t.post("/api/publish/plan", { draftIds: [], renameIds: [res.json().id] })
    ).json();
    await t.post("/api/publish/confirm", {
      planId: plan.planId,
      confirmedMergeIds: [],
      message: "Rename",
    });
    expect((await inbox())[0]!.path).toBe("01 Places/Vel Aran the White.md");

    t.repo.pushFromOutside({ "01 Places/Vel Aran the White.md": null });
    await t.services.sync();
    expect(await inbox()).toEqual([]);
  });

  it("makes no proposals by itself after a publish: it names the notes for the browser to ask about", async () => {
    const p = await start([GOOD]);
    await t.put("/api/settings/ai", { proposeOnPublish: true });
    await t.put("/api/drafts", {
      id: "publishdraft",
      path: VEL,
      kind: "edit",
      text: BODY + "\nOne more line.\n",
      revision: 0,
    });
    const plan = (
      await t.post("/api/publish/plan", { draftIds: ["publishdraft"], renameIds: [] })
    ).json();
    const done = await t.post("/api/publish/confirm", {
      planId: plan.planId,
      confirmedMergeIds: [],
      message: "Edit",
    });
    expect(done.json().published).toEqual([VEL]);
    // The server has no key of its own, so it asks nothing of the provider on its own.
    await new Promise((r) => setTimeout(r, 100));
    expect(p.calls).toHaveLength(0);
    expect(await inbox()).toEqual([]);
    // The follow-up request from the browser that published carries the key and does the work.
    expect((await propose()).json()).toEqual({ made: 3 });
    expect(p.calls).toHaveLength(1);
  });
});

describe("a run over a folder", () => {
  it("lists the entries and estimates the cost, and makes no call itself", async () => {
    const p = await start([GOOD]);
    t.repo.pushFromOutside({
      "01 Places/Second.md": "# Second\n\nFounded in the dry year.\n",
    });
    await t.services.sync();
    const candidates = t.services.fields.candidates("01 Places");
    const res = (await t.post("/api/proposals/job", { folder: "01 Places" })).json();
    expect(res.paths).toEqual(candidates);
    expect(res.entries).toBe(candidates.length);
    expect(res.estimateUsd).toBeGreaterThan(0);
    // The browser reads the entries one at a time; the server does nothing on its own.
    expect(p.calls).toHaveLength(0);
    expect((await t.get("/api/proposals/job")).statusCode).toBe(404);
    expect((await t.del("/api/proposals/job")).statusCode).toBe(404);
  });

  it("goes on with the key of each request, and with none afterwards", async () => {
    const p = await start([GOOD, GOOD], { keys: false });
    const none = await t.post("/api/proposals/fields", { path: VEL });
    expect(none.json().error.code).toBe("ai_key_missing");
    t.keys = { openrouter: KEY };
    expect((await t.post("/api/proposals/fields", { path: VEL })).statusCode).toBe(200);
    t.keys = {};
    // Nothing started in the request is left to run once it is over.
    await new Promise((r) => setTimeout(r, 50));
    expect(p.calls.length).toBe(1);
    expect(p.calls.every((c) => c.auth === `Bearer ${KEY}`)).toBe(true);
  });
});

describe("entry ids", () => {
  it("returns the id an entry has, or writes a new one through a draft", async () => {
    await start([GOOD], { setUp: false });
    const id = await t.services.changer.ensureId(VEL);
    expect(id).toMatch(/^[a-z0-9]{8}$/);
    expect(await t.services.changer.ensureId(VEL)).toBe(id);
    const un = UnpublishedResponse.parse((await t.get("/api/unpublished")).json());
    expect(un.drafts).toHaveLength(1);
    expect(un.drafts[0]!.text).toBe(`---\nid: ${id}\n---\n${BODY}`);
    expect(un.drafts[0]!.origins).toEqual([]);
    expect(t.repo.remoteFile(VEL)).toBe(BODY);
  });
});

describe("a model of their own for character chats", () => {
  it("borrows the Lore conversations model until one is chosen, and keeps its own after", async () => {
    const models = { extraction: null, conversation: "openrouter:a/talk", art: null };
    expect(modelFor({ ...models, characters: null }, "characters")).toBe("openrouter:a/talk");
    expect(modelFor({ ...models, characters: "x:b" }, "characters")).toBe("x:b");
    expect(
      modelFor({ ...models, conversation: null, characters: "x:b" }, "conversation"),
    ).toBeNull();
    await start([]);
    let res = await t.put("/api/settings/ai", { models: { characters: "openrouter:a/voice" } });
    expect(res.statusCode, res.body).toBe(200);
    expect((await settings()).models.characters).toBe("openrouter:a/voice");
    res = await t.put("/api/settings/ai", { models: { characters: null } });
    expect(res.statusCode, res.body).toBe(200);
    expect((await settings()).models.characters ?? null).toBeNull();
  });
});
