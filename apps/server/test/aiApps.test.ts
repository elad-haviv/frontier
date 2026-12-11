/**
 * AI apps (stage 62): Frontier's own sign-in for Claude, ChatGPT and the rest, and the MCP
 * endpoint they call. The whole trip an app makes, from registering to calling a tool, and the
 * rules that keep a connection inside what the person allowed.
 */
import { createHash, randomBytes } from "node:crypto";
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
    const note = await mcp(token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(note.statusCode).toBe(202);
    const list = await mcp(token, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = list.json().result.tools as {
      name: string;
      annotations: { readOnlyHint: boolean };
      inputSchema: { type: string };
    }[];
    expect(tools.map((x) => x.name)).toContain("get_entry");
    expect(tools.every((x) => x.annotations.readOnlyHint)).toBe(true);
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
