/**
 * AI apps (stage 62): Frontier's own sign-in for Claude, ChatGPT and the rest, and the MCP
 * endpoint they call. The whole trip an app makes, from registering to calling a tool, and the
 * rules that keep a connection inside what the person allowed.
 */
import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addMember, addPerson, type Client, makeTestApp, type TestApp } from "./helpers/app.js";

let t: TestApp;
let writer: Client;
let reader: Client;
let slug: string;
let projectId: string;
const MIRA = "02 People/Mira.md";
const SECRET = "A plan not yet saved";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";

const form = (body: Record<string, string>) => new URLSearchParams(body).toString();

beforeAll(async () => {
  t = await makeTestApp({ LOGIN_ATTEMPTS: "100" });
  await t.login();
  const first = (await t.server.projects.all())[0]!;
  slug = first.slug;
  projectId = first.id;
  writer = await addPerson(t, "Wren Writer", "writer@example.com");
  reader = await addPerson(t, "Reed Reader", "reader@example.com");
  await addMember(t, first.id, writer.id, "writer");
  await addMember(t, first.id, reader.id, "reader");
  const base = `/api/p/${slug}`;
  const mira = (await writer.get(`${base}/entries?path=${encodeURIComponent(MIRA)}`)).json();
  const edit = await writer.put(`${base}/drafts`, {
    id: "draftmira001",
    kind: "edit",
    path: MIRA,
    text: `${mira.text}\n\n${SECRET}\n`,
    revision: 1,
    baseBlob: mira.blob,
  });
  expect(edit.statusCode, edit.body).toBe(200);
});
afterAll(() => t.close());

async function register(): Promise<string> {
  const res = await t.app.inject({
    method: "POST",
    url: "/api/oauth/register",
    headers: { "content-type": "application/json", origin: "https://claude.ai" },
    payload: JSON.stringify({ client_name: "Claude", redirect_uris: [CALLBACK] }),
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().client_id;
}

/** The whole sign-in, as a person allowing the given access. Returns the tokens. */
async function connect(
  who: Client,
  grants: Record<string, "read" | "write">,
): Promise<{ access_token: string; refresh_token: string; clientId: string }> {
  const clientId = await register();
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const auth = await t.app.inject({
    method: "GET",
    url: "/api/oauth/authorize",
    query: {
      response_type: "code",
      client_id: clientId,
      redirect_uri: CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "xyz",
      resource: `${t.server.config.publicUrl.replace(/\/$/, "")}/mcp`,
    },
  });
  expect(auth.statusCode, auth.body).toBe(302);
  const to = String(auth.headers.location);
  expect(to).toMatch(/^\/connect\?request=/);
  const id = decodeURIComponent(to.split("request=")[1]!);
  const view = await who.get(`/api/oauth/requests/${id}`);
  expect(view.statusCode, view.body).toBe(200);
  expect(view.json().name).toBe("Claude");
  expect(view.json().site).toBe("claude.ai");
  const decided = await who.post(`/api/oauth/requests/${id}`, { allow: true, grants });
  expect(decided.statusCode, decided.body).toBe(200);
  const back = new URL(decided.json().redirect);
  expect(back.origin + back.pathname).toBe(CALLBACK);
  expect(back.searchParams.get("state")).toBe("xyz");
  const code = back.searchParams.get("code")!;
  const token = await t.app.inject({
    method: "POST",
    url: "/api/oauth/token",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    payload: form({
      grant_type: "authorization_code",
      code,
      redirect_uri: CALLBACK,
      client_id: clientId,
      code_verifier: verifier,
    }),
  });
  expect(token.statusCode, token.body).toBe(200);
  return { ...token.json(), clientId };
}

async function mcp(token: string | null, body: unknown) {
  return t.app.inject({
    method: "POST",
    url: "/mcp",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    payload: JSON.stringify(body),
  });
}

async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await mcp(token, {
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: { name, arguments: args },
  });
  expect(res.statusCode, res.body).toBe(200);
  const result = res.json().result as { content: { text: string }[]; isError?: boolean };
  return { text: result.content[0]!.text, isError: result.isError === true };
}

describe("discovery", () => {
  it("serves the resource and authorization server metadata", async () => {
    const pr = await t.app.inject({
      method: "GET",
      url: "/.well-known/oauth-protected-resource/mcp",
    });
    expect(pr.statusCode).toBe(200);
    expect(pr.json().resource).toMatch(/\/mcp$/);
    const as = await t.app.inject({
      method: "GET",
      url: "/.well-known/oauth-authorization-server",
    });
    expect(as.json().code_challenge_methods_supported).toEqual(["S256"]);
    expect(as.json().client_id_metadata_document_supported).toBe(true);
    expect(as.json().token_endpoint_auth_methods_supported).toContain("none");
  });

  it("answers a call without a token with 401 and where to sign in", async () => {
    const res = await mcp(null, { jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    expect(res.statusCode).toBe(401);
    expect(res.headers["www-authenticate"]).toMatch(
      /resource_metadata="[^"]+oauth-protected-resource\/mcp"/,
    );
  });
});

describe("a writer connects with read and write", () => {
  let token: string;
  beforeAll(async () => {
    token = (await connect(writer, { [projectId]: "write" })).access_token;
  });

  it("initializes and lists tools that say they only read", async () => {
    const init = await mcp(token, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test" } },
    });
    expect(init.json().result.protocolVersion).toBe("2025-06-18");
    expect(init.json().result.instructions).toContain("frontier_guide");
    expect(init.json().result.instructions).toContain("list_tasks");
    const note = await mcp(token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(note.statusCode).toBe(202);
    const list = await mcp(token, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = list.json().result.tools as {
      name: string;
      annotations: { readOnlyHint: boolean };
      inputSchema: { type: string };
    }[];
    expect(tools.map((x) => x.name)).toContain("get_entry");
    const reads = tools.filter((x) => x.annotations.readOnlyHint).map((x) => x.name);
    expect(reads).toContain("search");
    expect(reads).not.toContain("edit_entry");
    expect(reads).not.toContain("save_version");
    expect(tools.every((x) => x.inputSchema.type === "object")).toBe(true);
  });

  it("reads an entry, with the person's own unsaved change", async () => {
    const { text, isError } = await tool(token, "get_entry", { path: "02 People/Mira" });
    expect(isError).toBe(false);
    const entry = JSON.parse(text);
    expect(entry.text).toContain(SECRET);
    expect(entry.unsaved).toBe(true);
    expect(entry.blob).toBeUndefined();
  });

  it("lists projects, searches, lists entries, maps, relations and the guide", async () => {
    expect(JSON.parse((await tool(token, "list_projects")).text)[0].access).toBe("read and write");
    const found = JSON.parse((await tool(token, "search", { query: "Mira" })).text);
    expect(found.some((r: { path: string }) => r.path === MIRA)).toBe(true);
    const top = JSON.parse((await tool(token, "list_entries")).text);
    expect(top.folders.length).toBeGreaterThan(0);
    const people = JSON.parse((await tool(token, "list_entries", { folder: "02 People" })).text);
    expect(people.entries.some((e: { path: string }) => e.path === MIRA)).toBe(true);
    expect((await tool(token, "list_maps")).isError).toBe(false);
    expect((await tool(token, "get_relations")).isError).toBe(false);
    expect((await tool(token, "list_chronicles")).isError).toBe(false);
    expect((await tool(token, "get_types")).isError).toBe(false);
    expect((await tool(token, "frontier_guide")).text).toContain("# Working in a Frontier world");
  });

  it("tells the AI in words about a missing entry or a wrong project", async () => {
    const missing = await tool(token, "get_entry", { path: "Nowhere/Nobody.md" });
    expect(missing.isError).toBe(true);
    const wrong = await tool(token, "list_maps", { project: "no-such-world" });
    expect(wrong.isError).toBe(true);
    expect(wrong.text).toContain(slug);
  });

  it("lists the connection in Settings, and disconnecting ends it", async () => {
    const list = (await writer.get("/api/ai-apps")).json();
    expect(list.connections).toHaveLength(1);
    expect(list.connections[0].grants[0].access).toBe("write");
    // Another person does not see it, nor can end it.
    expect((await reader.get("/api/ai-apps")).json().connections).toHaveLength(0);
    const id = list.connections[0].id;
    expect((await reader.del(`/api/ai-apps/${id}`)).statusCode).toBe(404);
    expect((await writer.del(`/api/ai-apps/${id}`)).statusCode).toBe(200);
    expect((await mcp(token, { jsonrpc: "2.0", id: 1, method: "ping" })).statusCode).toBe(401);
  });
});

describe("read only", () => {
  it("sees the saved library only, never the unsaved change", async () => {
    const { access_token } = await connect(writer, { [projectId]: "read" });
    const entry = JSON.parse((await tool(access_token, "get_entry", { path: MIRA })).text);
    expect(entry.text).not.toContain(SECRET);
    const names = await tool(access_token, "edit_names", {
      path: MIRA,
      set: [{ language: "Hebrew", name: "מירה" }],
    });
    expect(names.isError).toBe(true);
  });

  it("a reader cannot be given write", async () => {
    const clientId = await register();
    const challenge = createHash("sha256").update("v".repeat(43)).digest("base64url");
    const auth = await t.app.inject({
      method: "GET",
      url: "/api/oauth/authorize",
      query: {
        response_type: "code",
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_challenge: challenge,
        code_challenge_method: "S256",
      },
    });
    const id = decodeURIComponent(String(auth.headers.location).split("request=")[1]!);
    const res = await reader.post(`/api/oauth/requests/${id}`, {
      allow: true,
      grants: { [projectId]: "write" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("writes", () => {
  let token: string;
  const base = () => `/api/p/${slug}`;
  const json = (s: string) => JSON.parse(s);
  beforeAll(async () => {
    token = (await connect(writer, { [projectId]: "write" })).access_token;
  });

  it("makes an entry as the person's unsaved change, marked from Claude", async () => {
    const made = await tool(token, "create_entry", {
      path: "02 People/Tamsin",
      text: "---\ntype: Person\n---\n# Tamsin\n\nA ferry pilot.\n\n## Deeds\n\nCrossed the Sound.\n",
    });
    expect(made.isError, made.text).toBe(false);
    const again = await tool(token, "create_entry", { path: "02 People/Tamsin.md", text: "x" });
    expect(again.isError).toBe(true);
    const unsaved = (await writer.get(`${base()}/unpublished`)).json();
    const draft = unsaved.drafts.find((d: { path: string }) => d.path === "02 People/Tamsin.md");
    expect(draft.via).toBe("Claude");
    // Nobody else sees it.
    const other = await reader.get(
      `${base()}/entries?path=${encodeURIComponent("02 People/Tamsin.md")}`,
    );
    expect(other.statusCode).toBe(404);
  });

  it("edits in place: a passage, a section, a field", async () => {
    const r = await tool(token, "edit_entry", {
      path: "02 People/Tamsin.md",
      edits: [{ find: "A ferry pilot.", replace: "A ferry pilot of Merrow." }],
      add: "Saved the drowned bell.",
      under: "Deeds",
      fields: { born: "212 AR" },
    });
    expect(r.isError, r.text).toBe(false);
    const entry = json((await tool(token, "get_entry", { path: "02 People/Tamsin.md" })).text);
    expect(entry.text).toContain("A ferry pilot of Merrow.");
    expect(entry.text).toMatch(/Crossed the Sound\.\n\nSaved the drowned bell\./);
    expect(entry.text).toMatch(/born: 212 AR/);
    const missing = await tool(token, "edit_entry", {
      path: "02 People/Tamsin.md",
      edits: [{ find: "not there", replace: "x" }],
    });
    expect(missing.isError).toBe(true);
  });

  it("reads and changes names in other languages (stage 89)", async () => {
    const path = "02 People/Tamsin.md";
    const set = await tool(token, "edit_names", {
      path,
      set: [
        { language: "mira", name: "Zeth", means: "grey" },
        { language: "Hebrew", name: "תמסין" },
      ],
    });
    expect(set.isError, set.text).toBe(false);
    const text = async () => json((await tool(token, "get_entry", { path })).text).text;
    // An entry's name is written as a link to it; a word with no entry stays a word.
    expect(await text()).toContain('in: "[[Mira]]"');
    expect(await text()).toContain("in: Hebrew");
    expect(json((await tool(token, "list_languages")).text).inUse).toEqual(
      expect.arrayContaining(["[[Mira]]", "Hebrew"]),
    );
    const names = async (language: string) =>
      json((await tool(token, "names_in_language", { language })).text).names;
    const zeth = { path, title: "Tamsin", name: "Zeth", means: "grey" };
    expect(await names("Mira")).toEqual([zeth]);
    expect(await names(MIRA)).toEqual([zeth]);
    expect(await names("hebrew")).toEqual([{ path, title: "Tamsin", name: "תמסין" }]);

    // A correction keeps the other names, and a replacement is one call.
    await tool(token, "edit_names", {
      path,
      set: [{ language: "[[Mira]]", name: "Zeth", means: "" }],
    });
    expect(await names("Mira")).toEqual([{ path, title: "Tamsin", name: "Zeth" }]);
    await tool(token, "edit_names", {
      path,
      remove: [{ language: "Mira", name: "zeth" }],
      set: [{ language: "Mira", name: "Aru" }],
    });
    expect(await names("Mira")).toEqual([{ path, title: "Tamsin", name: "Aru" }]);
    expect(await names("Hebrew")).toHaveLength(1);

    const missing = await tool(token, "edit_names", { path, remove: [{ language: "Greek" }] });
    expect(missing.isError).toBe(true);
    const nowhere = await tool(token, "names_in_language", { language: "Nowhere/None" });
    expect(nowhere.isError).toBe(true);
    const cleared = await tool(token, "edit_names", {
      path,
      remove: [{ language: "Mira" }, { language: "Hebrew" }],
    });
    expect(cleared.isError, cleared.text).toBe(false);
    expect(await text()).not.toContain("translations");
  });

  it("changes no names while the entry has one that cannot be read", async () => {
    const path = "02 People/Tamsin.md";
    await tool(token, "edit_entry", { path, fields: { translations: [{ in: "Hebrew" }] } });
    const r = await tool(token, "edit_names", { path, set: [{ language: "Greek", name: "T" }] });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("has no `name`");
    await tool(token, "edit_entry", { path, fields: { translations: [] } });
  });

  it("edits an entry the person already changed, on top of their change", async () => {
    const r = await tool(token, "edit_entry", { path: MIRA, add: "From the AI." });
    expect(r.isError, r.text).toBe(false);
    const mine = (await writer.get(`${base()}/entries?path=${encodeURIComponent(MIRA)}`)).json();
    expect(mine.text).toContain(SECRET);
    expect(mine.text).toContain("From the AI.");
  });

  it("makes a Tree and adds and removes a tie in it, changing no entry (stage 63)", async () => {
    const before = json(
      (await tool(token, "get_entry", { path: "02 People/Tamsin.md" })).text,
    ).text;
    const tree = await tool(token, "create_tree", {
      name: "Tamsin's line",
      kind: "parent",
      start: "02 People/Tamsin.md",
    });
    expect(tree.isError, tree.text).toBe(false);
    const trees = json((await tool(token, "list_trees")).text);
    const id = trees.trees.find((x: { name: string }) => x.name === "Tamsin's line").id;
    const add = await tool(token, "add_tie", {
      tree: id,
      entry: "02 People/Tamsin.md",
      kind: "parent",
      other: MIRA,
    });
    expect(add.isError, add.text).toBe(false);
    // A name with no entry yet is kept as a name.
    const stub = await tool(token, "add_tie", {
      tree: id,
      entry: "02 People/Tamsin.md",
      kind: "child",
      other: "Little Oren",
    });
    expect(stub.isError, stub.text).toBe(false);
    const ties = json((await tool(token, "get_relations", { entry: "02 People/Tamsin.md" })).text);
    expect(ties.trees[0].ties).toEqual([
      { kind: "parent", a: MIRA, b: "02 People/Tamsin.md" },
      { kind: "parent", a: "02 People/Tamsin.md", b: "Little Oren" },
    ]);
    // The entry is as it was.
    expect(json((await tool(token, "get_entry", { path: "02 People/Tamsin.md" })).text).text).toBe(
      before,
    );
    expect((await tool(token, "edit_tree", { tree: id, name: "The Pilots" })).isError).toBe(false);
    const gone = await tool(token, "remove_tie", {
      tree: id,
      entry: "02 People/Tamsin.md",
      kind: "parent",
      other: MIRA,
    });
    expect(gone.isError, gone.text).toBe(false);
    const left = json((await tool(token, "get_relations", { tree: id })).text);
    expect(left.trees[0].ties).toHaveLength(1);
  });

  it("makes a chronicle and changes its spans", async () => {
    const made = await tool(token, "create_chronicle", { title: "The Ferry Years" });
    expect(made.isError, made.text).toBe(false);
    const id = /\(id ([a-z0-9]+)\)/.exec(made.text)![1]!;
    const unsaved = (await writer.get(`${base()}/unpublished`)).json();
    const draft = unsaved.drafts.find((d: { path: string }) => d.path.includes(id));
    expect(draft.via).toBe("Claude");
    const span = await tool(token, "add_span", {
      chronicle: id,
      name: "Tamsin pilots the ferry",
      start: 230,
      end: { low: 250, high: 255 },
      entry: "02 People/Tamsin.md",
    });
    expect(span.isError, span.text).toBe(false);
    const spanId = /\(span ([a-z0-9]+)\)/.exec(span.text)![1]!;
    const event = await tool(token, "add_span", {
      chronicle: id,
      name: "The bell",
      point: true,
      start: 241,
    });
    expect(event.isError, event.text).toBe(false);
    expect(
      (await tool(token, "edit_span", { chronicle: id, span: spanId, end: "open" })).isError,
    ).toBe(false);
    const c = json((await tool(token, "get_chronicle", { chronicle: id })).text);
    expect(JSON.stringify(c)).toContain("Tamsin pilots the ferry");
    expect((await tool(token, "delete_span", { chronicle: id, span: spanId })).isError).toBe(false);
  });

  it("saves a version of its own changes, marked via Claude", async () => {
    const saved = await tool(token, "save_version", { message: "Tamsin the pilot" });
    expect(saved.isError, saved.text).toBe(false);
    const history = (await writer.get(`${base()}/history`)).json();
    expect(history.versions[0].message).toMatch(/Tamsin the pilot · via Claude/);
    // The reader now sees the saved entry.
    const other = await reader.get(
      `${base()}/entries?path=${encodeURIComponent("02 People/Tamsin.md")}`,
    );
    expect(other.statusCode).toBe(200);
  });

  it("discards a change", async () => {
    await tool(token, "edit_entry", { path: "02 People/Tamsin.md", add: "Scratch." });
    const r = await tool(token, "discard_change", { path: "02 People/Tamsin.md" });
    expect(r.isError, r.text).toBe(false);
    const entry = json((await tool(token, "get_entry", { path: "02 People/Tamsin.md" })).text);
    expect(entry.text).not.toContain("Scratch.");
  });

  it("refuses writes where it may only read", async () => {
    const ro = (await connect(reader, { [projectId]: "read" })).access_token;
    const r = await tool(ro, "create_entry", { path: "x/y.md", text: "y" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/only read/);
  });
});

describe("maps", () => {
  let token: string;
  let mapId: string;
  let space: { kind: string; width?: number; height?: number };
  const json = (s: string) => JSON.parse(s);
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await mcp(token, {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name, arguments: args },
    });
    return res.json().result as {
      content: { type: string; text?: string; data?: string; mimeType?: string }[];
      isError?: boolean;
    };
  };
  beforeAll(async () => {
    token = (await connect(writer, { [projectId]: "write" })).access_token;
    const made = await tool(token, "create_map", {
      title: "The Sound",
      kind: "flat",
      image: "99 Appendices/Images/map one.png",
    });
    expect(made.isError, made.text).toBe(false);
    mapId = /\(id ([a-z0-9]+)\)/.exec(made.text)![1]!;
    space = json((await tool(token, "get_map", { map: mapId })).text).space;
  });
  const inside = (fx: number, fy: number): [number, number] =>
    space.kind === "sphere"
      ? [fx * 360 - 180, 90 - fy * 180]
      : [fx * space.width!, fy * space.height!];

  it("draws a picture of the map with a grid and the features in view", async () => {
    const r = await call("look_at_map", { map: mapId, width: 512 });
    expect(r.isError).toBeFalsy();
    expect(r.content[0]!.type).toBe("image");
    expect(r.content[0]!.mimeType).toBe("image/png");
    const png = Buffer.from(r.content[0]!.data!, "base64");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(json(r.content[1]!.text!).features).toBeInstanceOf(Array);
  });

  it("adds a marker for an entry, a styled path and a zone, then changes and deletes", async () => {
    const marker = await tool(token, "add_marker", {
      map: mapId,
      at: inside(0.5, 0.5),
      entry: MIRA,
    });
    expect(marker.isError, marker.text).toBe(false);
    const markerId = /\(id ([a-z0-9]+)\)/.exec(marker.text)![1]!;
    const pathRes = await tool(token, "add_path", {
      map: mapId,
      points: [inside(0.1, 0.1), inside(0.2, 0.3), inside(0.3, 0.35)],
      name: "The Long Water",
      style: "River",
    });
    expect(pathRes.isError, pathRes.text).toBe(false);
    const zone = await tool(token, "add_zone", {
      map: mapId,
      points: [inside(0.6, 0.6), inside(0.8, 0.6), inside(0.7, 0.8)],
      name: "Greywood",
      style: "Forest",
      biome: "temperate-forest",
    });
    expect(zone.isError, zone.text).toBe(false);
    const off = await tool(token, "add_marker", { map: mapId, at: [9999, 9999], name: "Nowhere" });
    expect(off.isError).toBe(true);
    const read = json((await tool(token, "get_map", { map: mapId })).text);
    const m = read.features.find((f: { id: string }) => f.id === markerId);
    expect(m.entry).toBe(MIRA);
    const river = read.features.find((f: { name?: string }) => f.name === "The Long Water");
    expect(river.style).toBe("strriver");
    const styles = (await writer.get(`/api/p/${slug}/library-files/map-styles`)).json();
    expect(styles.file.styles.some((s: { id: string }) => s.id === "strriver")).toBe(true);
    const moved = await tool(token, "edit_feature", {
      map: mapId,
      feature: markerId,
      at: inside(0.55, 0.5),
      name: "Mira's house",
    });
    expect(moved.isError, moved.text).toBe(false);
    const area =
      space.kind === "sphere" ? [-30, -30, 30, 30] : [0, 0, space.width! / 2, space.height! / 2];
    const look = await call("look_at_map", { map: mapId, area });
    expect(look.content[0]!.type).toBe("image");
    expect((await tool(token, "delete_feature", { map: mapId, feature: markerId })).isError).toBe(
      false,
    );
    const unsaved = (await writer.get(`/api/p/${slug}/unpublished`)).json();
    const draft = unsaved.drafts.find((d: { path: string }) => d.path.includes(mapId));
    expect(draft.via).toBe("Claude");
  });

  it("lists the map tools, with delete marked as destructive", async () => {
    const list = await mcp(token, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = list.json().result.tools as {
      name: string;
      annotations: { readOnlyHint: boolean; destructiveHint: boolean };
    }[];
    const byName = new Map(tools.map((x) => [x.name, x]));
    expect(byName.get("look_at_map")!.annotations.readOnlyHint).toBe(true);
    expect(byName.get("delete_feature")!.annotations.destructiveHint).toBe(true);
    expect(byName.get("add_zone")!.annotations.readOnlyHint).toBe(false);
  });
});

describe("images", () => {
  let token: string;
  beforeAll(async () => {
    token = (await connect(writer, { [projectId]: "write" })).access_token;
  });

  it("adds an image from data, shows it in an entry, lists it and looks at it", async () => {
    const png = await sharp({
      create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 80, b: 40 } },
    })
      .png()
      .toBuffer();
    const added = await tool(token, "add_image", {
      data: `data:image/png;base64,${png.toString("base64")}`,
      name: "Harbor at dusk",
      entry: MIRA,
      caption: "The harbor at dusk",
      width: 300,
    });
    expect(added.isError, added.text).toBe(false);
    const path = /Added "([^"]+)"/.exec(added.text)![1]!;
    expect(path).toMatch(/Harbor at dusk\.png$/);
    const entry = JSON.parse((await tool(token, "get_entry", { path: MIRA })).text);
    expect(entry.text).toContain("![[Harbor at dusk.png|300]]\n*The harbor at dusk*");
    const unsaved = (await writer.get(`/api/p/${slug}/unpublished`)).json();
    const draft = unsaved.drafts.find((d: { path: string }) => d.path === path);
    expect(draft.via).toBe("Claude");
    const images = JSON.parse((await tool(token, "list_images")).text) as {
      path: string;
      unsaved?: boolean;
    }[];
    expect(images.find((i) => i.path === path)?.unsaved).toBe(true);
    const look = await mcp(token, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "look_at_image", arguments: { path } },
    });
    expect(look.json().result.content[0].type).toBe("image");
  });

  it("tags media and keeps playlists (stage 73)", async () => {
    const images = JSON.parse((await tool(token, "list_media", { kind: "image" })).text) as {
      path: string;
      name: string;
      kind: string;
    }[];
    const harbor = images.find((i) => i.name === "Harbor at dusk.png")!;
    expect(harbor.kind).toBe("image");
    const tagged = await tool(token, "tag_media", {
      file: "Harbor at dusk.png",
      add: ["#Harbour", "Night"],
    });
    expect(tagged.isError, tagged.text).toBe(false);
    expect(tagged.text).toContain("#harbour #night");
    const made = await tool(token, "edit_playlist", {
      playlist: "Harbour scenes",
      add: [harbor.path],
    });
    expect(made.isError, made.text).toBe(false);
    const listed = JSON.parse(
      (await tool(token, "list_media", { tag: "harbour", playlist: "Harbour scenes" })).text,
    ) as { path: string; tags?: string[]; playlists?: string[] }[];
    expect(listed).toEqual([
      expect.objectContaining({
        path: harbor.path,
        tags: ["harbour", "night"],
        playlists: ["Harbour scenes"],
      }),
    ]);
    expect((await tool(token, "edit_playlist", { playlist: "Nope", delete: true })).isError).toBe(
      true,
    );
  });

  it("refuses data that is not an image, and both or neither of url and data", async () => {
    expect((await tool(token, "add_image", { data: "bm90IGFuIGltYWdl" })).isError).toBe(true);
    expect((await tool(token, "add_image", {})).isError).toBe(true);
    const missing = await tool(token, "add_image", {
      data: "bm90",
      entry: "Nowhere/Nobody.md",
    });
    expect(missing.isError).toBe(true);
  });
});

describe("studio", () => {
  let token: string;
  const json = (s: string) => JSON.parse(s);
  beforeAll(async () => {
    token = (await connect(writer, { [projectId]: "write" })).access_token;
  });

  it("starts a work with parts, reads a part with its lore and changes it by passages", async () => {
    const made = await tool(token, "create_work", {
      title: "The Quay at Dusk",
      kind: "story",
      parts: [{ title: "One", text: "Mira walks the quay. The lamps come on." }, { title: "Two" }],
    });
    expect(made.isError, made.text).toBe(false);
    const work = json(made.text);
    expect(work.parts.map((x: { title: string }) => x.title)).toEqual(["One", "Two"]);
    expect(work.standing).toBe("outside");

    const list = json((await tool(token, "list_works")).text);
    expect(list.works.some((w: { title: string }) => w.title === "The Quay at Dusk")).toBe(true);

    const part = json(
      (await tool(token, "get_part", { work: "the quay at dusk", part: "1" })).text,
    );
    expect(part.text).toContain("Mira walks the quay.");
    expect(part.lore.some((l: { path: string }) => l.path === "02 People/Mira.md")).toBe(true);

    // The whole text of a written part is not replaced unless the person asked.
    const whole = await tool(token, "write_part", {
      work: work.id,
      part: "One",
      text: "Something else entirely.",
    });
    expect(whole.isError).toBe(true);
    expect(whole.text).toMatch(/no earlier versions/);

    const twice = await tool(token, "write_part", {
      work: work.id,
      part: "One",
      edits: [
        { find: "The", replace: "A" },
        { find: "nowhere", replace: "x" },
      ],
    });
    expect(twice.isError).toBe(true);

    const edited = await tool(token, "write_part", {
      work: work.id,
      part: "One",
      edits: [{ find: "The lamps come on.", replace: "The lamps come on one by one." }],
      add: "She counts them.",
      status: "draft",
    });
    expect(edited.isError, edited.text).toBe(false);
    const after = json((await tool(token, "get_part", { work: work.id, part: "One" })).text);
    expect(after.text).toBe(
      "Mira walks the quay. The lamps come on one by one.\n\nShe counts them.\n",
    );
    expect(after.part.status).toBe("draft");

    const rewritten = await tool(token, "write_part", {
      work: work.id,
      part: "Two",
      text: "An empty part takes a whole text.",
    });
    expect(rewritten.isError, rewritten.text).toBe(false);

    const added = await tool(token, "add_part", { work: work.id, title: "Zero", after: "One" });
    expect(added.isError, added.text).toBe(false);
    await tool(token, "write_part", { work: work.id, part: "Zero", before: "One" });
    const order = json((await tool(token, "get_work", { work: work.id })).text);
    expect(order.parts.map((x: { title: string }) => x.title)).toEqual(["Zero", "One", "Two"]);

    const gone = await tool(token, "delete_part", { work: work.id, part: "Zero" });
    expect(gone.isError, gone.text).toBe(false);
    const missing = await tool(token, "get_part", { work: work.id, part: "Zero" });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/Its parts are/);
  });

  it("keeps a ledger the person rules on", async () => {
    await tool(token, "create_work", { title: "Ledgered" });
    const row = await tool(token, "add_ledger_row", {
      work: "Ledgered",
      about: "new",
      work_says: "The quay has forty lamps.",
      comment: "No entry counts the lamps.",
    });
    expect(row.isError, row.text).toBe(false);
    const id = /row ([a-z0-9]{12})/.exec(row.text)![1]!;
    const ruled = await tool(token, "rule_on_ledger_row", {
      work: "Ledgered",
      row: id,
      ruling: "keep",
    });
    expect(ruled.text).toMatch(/Keep here only/);
    const work = json((await tool(token, "get_work", { work: "Ledgered" })).text);
    expect(work.ledger[0]).toMatchObject({
      about: "New here",
      work_says: "The quay has forty lamps.",
      ruling: "Keep here only",
    });
    await tool(token, "edit_work", { work: "Ledgered", standing: "canon", keep_out: ["dragons"] });
    const changed = json((await tool(token, "get_work", { work: "Ledgered" })).text);
    expect(changed.standing).toBe("canon");
    expect(changed.keep_out).toEqual(["dragons"]);
    expect((await tool(token, "delete_work", { work: "Ledgered" })).isError).toBe(false);
    expect((await tool(token, "get_work", { work: "Ledgered" })).isError).toBe(true);
  });

  it("reads a script as shots", async () => {
    await tool(token, "create_work", {
      title: "Reel",
      kind: "script",
      parts: [
        {
          title: "Open",
          text: "**[Visual Idea: The flats at low tide.]**\n\n**[Audio: Wind.]**\n\nThe tide is sung in.\n\n[Visual: A map.]\n\nThe harbor is old.",
        },
      ],
    });
    const shots = json((await tool(token, "get_shots", { work: "Reel", part: "Open" })).text);
    expect(shots.shots).toHaveLength(2);
    expect(shots.shots[0]).toMatchObject({ visual: "The flats at low tide.", audio: "Wind." });
    expect(shots.shots[1].audio).toBe("continues");
    expect(shots.narration).toContain("The harbor is old.");
    expect(shots.narration).not.toContain("Visual");
  });

  it("keeps a look sheet, where a lore line must be the entry's own words", async () => {
    const mira = json((await tool(token, "get_entry", { path: "02 People/Mira.md" })).text);
    const words = /[A-Z][^.\n[\]]{12,60}\./.exec(mira.text.split("---").pop()!)![0];
    const none = await tool(token, "get_look_sheet", { entry: "02 People/Mira" });
    expect(none.text).toMatch(/no look sheet yet/);
    const saved = await tool(token, "save_look_sheet", {
      entry: "02 People/Mira",
      add_lines: [
        { text: words, source: "lore" },
        { text: "A green scarf she never wrote about", source: "lore" },
        { text: "Tall, with a limp", source: "improvised" },
      ],
      never_show: ["armor"],
    });
    expect(saved.isError, saved.text).toBe(false);
    const sheet = json(saved.text);
    expect(sheet.lines.map((l: { source: string }) => l.source)).toEqual([
      "lore",
      "choice",
      "improvised",
    ]);
    const next = json(
      (
        await tool(token, "save_look_sheet", {
          entry: "02 People/Mira.md",
          set_lines: [{ id: sheet.lines[2].id, source: "choice" }],
          remove_lines: [sheet.lines[1].id],
        })
      ).text,
    );
    expect(next.lines).toHaveLength(2);
    expect(next.lines[1]).toMatchObject({ text: "Tall, with a limp", source: "choice" });
    expect(next.never_show).toEqual(["armor"]);
    const all = json((await tool(token, "list_look_sheets")).text);
    expect(all.looks.some((l: { path: string }) => l.path === "02 People/Mira.md")).toBe(true);
    expect((await tool(token, "delete_look_sheet", { entry: "02 People/Mira" })).isError).toBe(
      false,
    );
  });

  it("is closed to a connection that may only read", async () => {
    const ro = (await connect(writer, { [projectId]: "read" })).access_token;
    const r = await tool(ro, "list_works");
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/only read/);
  });
});

describe("tokens", () => {
  it("refresh tokens rotate, and changing access ends older access tokens", async () => {
    const first = await connect(writer, { [projectId]: "write" });
    const refreshed = await t.app.inject({
      method: "POST",
      url: "/api/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: form({
        grant_type: "refresh_token",
        refresh_token: first.refresh_token,
        client_id: first.clientId,
      }),
    });
    expect(refreshed.statusCode, refreshed.body).toBe(200);
    expect(refreshed.json().refresh_token).not.toBe(first.refresh_token);
    const wrongApp = await t.app.inject({
      method: "POST",
      url: "/api/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: form({
        grant_type: "refresh_token",
        refresh_token: refreshed.json().refresh_token,
        client_id: "app_other",
      }),
    });
    expect(wrongApp.statusCode).toBe(400);
    expect(wrongApp.json().error).toBe("invalid_grant");
    const id = (await writer.get("/api/ai-apps")).json().connections[0].id;
    expect(
      (await writer.put(`/api/ai-apps/${id}`, { grants: { [projectId]: "read" } })).statusCode,
    ).toBe(200);
    expect(
      (await mcp(refreshed.json().access_token, { jsonrpc: "2.0", id: 1, method: "ping" }))
        .statusCode,
    ).toBe(401);
  });

  it("a code needs the right verifier, and works once", async () => {
    const clientId = await register();
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const auth = await t.app.inject({
      method: "GET",
      url: "/api/oauth/authorize",
      query: {
        response_type: "code",
        client_id: clientId,
        redirect_uri: CALLBACK,
        code_challenge: challenge,
        code_challenge_method: "S256",
      },
    });
    const id = decodeURIComponent(String(auth.headers.location).split("request=")[1]!);
    const code = new URL(
      (
        await writer.post(`/api/oauth/requests/${id}`, {
          allow: true,
          grants: { [projectId]: "read" },
        })
      ).json().redirect,
    ).searchParams.get("code")!;
    const bad = await t.app.inject({
      method: "POST",
      url: "/api/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: form({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        code_verifier: randomBytes(32).toString("base64url"),
      }),
    });
    expect(bad.json().error).toBe("invalid_grant");
    // The failed try used the code up.
    const again = await t.app.inject({
      method: "POST",
      url: "/api/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: form({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        code_verifier: verifier,
      }),
    });
    expect(again.json().error).toBe("invalid_grant");
  });

  it("refuses a redirect the app did not register, and an app sent no further", async () => {
    const clientId = await register();
    const auth = await t.app.inject({
      method: "GET",
      url: "/api/oauth/authorize",
      query: {
        response_type: "code",
        client_id: clientId,
        redirect_uri: "https://evil.example/cb",
        code_challenge: "a".repeat(43),
        code_challenge_method: "S256",
      },
    });
    expect(auth.headers.location).toBe("/connect?problem=wrong_return");
    const reg = await t.app.inject({
      method: "POST",
      url: "/api/oauth/register",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ redirect_uris: ["http://evil.example/cb"] }),
    });
    expect(reg.statusCode).toBe(400);
  });

  it("a ticket header from outside is refused", async () => {
    const res = await t.app.inject({
      method: "GET",
      url: `/api/p/${slug}/tree`,
      headers: { "x-frontier-ai-ticket": "guess" },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("private notes (stage 43) through the connector", () => {
  let token: string;
  let id: string;
  let hidden: string;
  const base = () => `/api/p/${slug}`;
  const json = (s: string) => JSON.parse(s);
  const mine = async () =>
    (await writer.get(`${base()}/notes?path=${encodeURIComponent(MIRA)}`)).json().notes as {
      id: string;
      parent: string | null;
      title: string;
      text: string;
      ai: boolean;
    }[];
  const post = async (body: Record<string, unknown>) =>
    (await writer.post(`${base()}/notes`, { path: MIRA, ...body })).json().note.id as string;
  beforeAll(async () => {
    token = (await connect(writer, { [projectId]: "write" })).access_token;
    id = await post({ title: "Twist", text: "She skims the weights." });
    hidden = await post({ title: "Cellar", text: "Never tell the AI.", ai: false });
  });

  it("reads the person's notes that allow it, and never the others", async () => {
    const got = await tool(token, "get_notes", { path: "02 People/Mira" });
    expect(got.isError, got.text).toBe(false);
    expect(json(got.text).notes.map((n: { id: string }) => n.id)).toEqual([id]);
    expect(got.text).not.toContain("Never tell");
    const entry = json((await tool(token, "get_entry", { path: MIRA })).text);
    expect(entry.privateNotes).toBe(1);
    const found = json((await tool(token, "search_notes", { query: "skims" })).text);
    expect(found[0].path).toBe(MIRA);
    expect(json((await tool(token, "search_notes", { query: "Never" })).text)).toEqual([]);
  });

  it("shows an open follow-up of a hidden note without naming that note", async () => {
    const open = await post({ parent: hidden, text: "Open one.", ai: true });
    const { text } = await tool(token, "get_notes", { path: MIRA });
    expect(text).toContain("Open one.");
    expect(text).not.toContain(hidden);
    await writer.del(`${base()}/notes/${open}`);
  });

  it("adds, follows up and edits, saved at once", async () => {
    const r = await tool(token, "add_note", {
      path: MIRA,
      text: "Only Ruun knows.",
      follow_up_of: id,
    });
    expect(r.isError, r.text).toBe(false);
    expect((await mine()).find((n) => n.text === "Only Ruun knows.")).toMatchObject({
      parent: id,
      ai: true,
    });
    const e = await tool(token, "edit_note", {
      path: MIRA,
      note: id,
      title: "The twist",
      edits: [{ find: "weights", replace: "scales" }],
      add: "Since the war.",
    });
    expect(e.isError, e.text).toBe(false);
    expect((await mine()).find((n) => n.id === id)).toMatchObject({
      title: "The twist",
      text: "She skims the scales.\n\nSince the war.",
    });
    const nowhere = await tool(token, "add_note", { path: "Nowhere/Nobody", text: "x" });
    expect(nowhere.isError).toBe(true);
  });

  it("cannot change, follow up or delete a hidden note, nor delete one above it", async () => {
    const tries = [
      await tool(token, "edit_note", { path: MIRA, note: hidden, text: "x" }),
      await tool(token, "add_note", { path: MIRA, text: "x", follow_up_of: hidden }),
      await tool(token, "delete_note", { note: hidden }),
    ];
    expect(tries.every((r) => r.isError)).toBe(true);
    const under = await post({ parent: id, text: "Kept from AI.", ai: false });
    expect((await tool(token, "delete_note", { note: id })).isError).toBe(true);
    expect((await mine()).map((n) => n.id)).toEqual(expect.arrayContaining([id, hidden, under]));
    await writer.del(`${base()}/notes/${under}`);
  });

  it("deletes a note with its follow-ups and brings them back", async () => {
    const before = await mine();
    expect((await tool(token, "delete_note", { note: id })).isError).toBe(false);
    expect((await mine()).map((n) => n.id)).toEqual([hidden]);
    expect((await tool(token, "restore_note", { note: id })).isError).toBe(false);
    expect(await mine()).toEqual(before);
  });

  it("are nobody else's, and closed to a connection that only reads", async () => {
    const other = await addPerson(t, "Nell Writer", "nell@example.com");
    await addMember(t, projectId, other.id, "writer");
    const theirs = (await connect(other, { [projectId]: "write" })).access_token;
    expect(json((await tool(theirs, "get_notes", { path: MIRA })).text).notes).toEqual([]);
    expect((await tool(theirs, "edit_note", { path: MIRA, note: id, text: "x" })).isError).toBe(
      true,
    );
    expect((await tool(theirs, "delete_note", { note: id })).isError).toBe(true);
    const read = (await connect(writer, { [projectId]: "read" })).access_token;
    for (const [name, args] of [
      ["get_notes", { path: MIRA }],
      ["search_notes", { query: "skims" }],
      ["add_note", { path: MIRA, text: "x" }],
    ] as const) {
      expect((await tool(read, name, args)).isError).toBe(true);
    }
    const entry = json((await tool(read, "get_entry", { path: MIRA })).text);
    expect(entry.privateNotes).toBeUndefined();
  });
});

describe("workshop", () => {
  let token: string;
  const json = (s: string) => JSON.parse(s);
  beforeAll(async () => {
    token = (await connect(writer, { [projectId]: "write" })).access_token;
  });

  it("fills a board while talking, puts a card in an entry and closes the session", async () => {
    const made = await tool(token, "create_board", {
      title: "What the lamps know",
      question: "Who lights them?",
      entries: ["02 People/Mira"],
      groups: ["Lamps"],
    });
    expect(made.isError, made.text).toBe(false);
    const saved = await tool(token, "add_cards", {
      board: "what the lamps know",
      cards: [
        { text: "הם נדלקים לבד", said_by: "person", group: "Lamps", state: "chosen" },
        { text: "A lamplighter nobody sees", said_by: "you", group: "Still open" },
      ],
    });
    expect(saved.isError, saved.text).toBe(false);
    const [first, second] = json(saved.text).cards as { id: string }[];

    const aside = await tool(token, "edit_cards", {
      board: "What the lamps know",
      changes: [{ card: second!.id, state: "aside", reason: "Too easy." }],
    });
    expect(aside.isError, aside.text).toBe(false);

    const put = await tool(token, "edit_entry", {
      path: "02 People/Mira",
      add: "The lamps light by themselves when she passes.",
      from_card: { board: "What the lamps know", card: first!.id },
    });
    expect(put.isError, put.text).toBe(false);
    expect(put.text).toContain("now waits with it");

    const ended = await tool(token, "end_session", {
      board: "What the lamps know",
      summary: "The lamps light by themselves.",
      stopped_at: "Since when?",
    });
    expect(json(ended.text)).toMatchObject({ waiting_to_publish: 1, chosen_not_in_the_world: 0 });

    const board = json((await tool(token, "open_board", { board: "What the lamps know" })).text);
    expect(board.groups[0].cards[0]).toMatchObject({
      text: "הם נדלקים לבד",
      said_by: "the person",
      state: "Waiting to publish",
      entry: "02 People/Mira.md",
    });
    expect(board.set_aside[0]).toMatchObject({
      said_by: "Claude suggested it",
      why_set_aside: "Too easy.",
    });
    expect(board.sessions).toHaveLength(1);
    expect(board.sessions[0].stopped_at).toBe("Since when?");
    const list = json((await tool(token, "list_boards")).text);
    expect(list.boards[0].stopped_at).toBe("Since when?");
  });

  it("keeps tasks for the next chat, and says what is next", async () => {
    const board = "What the lamps know";
    const added = await tool(token, "add_tasks", {
      board,
      tasks: [{ text: "מי מדליק אותם", state: "now" }, { text: "Name the lamps" }],
    });
    expect(added.isError, added.text).toBe(false);
    const first = json(added.text);
    expect(first).toMatchObject({
      open_tasks: 2,
      working_on_now: { text: "מי מדליק אותם", state: "Working on now" },
      next_to_do: { text: "Name the lamps" },
    });
    const marked = await tool(token, "update_tasks", {
      board,
      changes: [{ task: first.tasks[0].id, state: "done", note: "Nobody does." }],
    });
    expect(json(marked.text)).toMatchObject({
      open_tasks: 1,
      next_to_do: { text: "Name the lamps" },
    });

    // Another chat asks what is left, without naming a board.
    token = (await connect(writer, { [projectId]: "write" })).access_token;
    const left = json((await tool(token, "list_tasks")).text);
    expect(left.boards).toMatchObject([{ title: board, open: [{ text: "Name the lamps" }] }]);
    const all = json((await tool(token, "list_tasks", { board, finished: true })).text);
    expect(all.finished).toMatchObject([{ state: "Done", note: "Nobody does." }]);
    const opened = json((await tool(token, "open_board", { board })).text);
    expect(opened.open_tasks).toHaveLength(1);
    expect(opened.done_tasks).toHaveLength(1);
  });

  it("names the boards there are when one is not found", async () => {
    const r = await tool(token, "open_board", { board: "Nowhere" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/The boards are: .*What the lamps know/);
  });

  it("is closed to a connection that may only read", async () => {
    const reads = (await connect(writer, { [projectId]: "read" })).access_token;
    expect((await tool(reads, "list_boards")).isError).toBe(true);
  });
});
