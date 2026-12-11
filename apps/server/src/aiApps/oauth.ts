/**
 * Frontier's own sign-in for AI apps (stage 62): an OAuth 2.1 authorization server, as the MCP
 * authorization spec and the apps (Claude, ChatGPT, Gemini) expect it. It serves:
 *
 *   - discovery: protected-resource metadata for `/mcp` and authorization-server metadata;
 *   - registration of apps, both ways the apps use: dynamic client registration, and client ID
 *     metadata documents (a client id that is an https address of the app's own description);
 *   - `authorize`, which sends the browser to the consent page (`/connect` in the web app), where the
 *     person, logged in as usual, chooses each project's access;
 *   - `token`, which trades a code (with PKCE, S256 only) or a refresh token (rotated) for tokens;
 *   - `revoke`, and the person's own list of connections for Settings › AI apps.
 *
 * Apps are public clients: no client secret is issued or checked. What protects a code is PKCE and
 * the exact redirect address the app registered.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  AiGrantsRequest,
  ConnectDecision,
  roleAtLeast,
  type AiAppsResponse,
  type AiConnectionView,
  type AiGrants,
  type ConnectAnswer,
  type ConnectRequestView,
} from "@frontier/schema";
import { z } from "zod";
import { personOf } from "../auth/session.js";
import { PUBLIC } from "../auth/openness.js";
import { ApiError } from "../errors.js";
import type { Server } from "../server.js";
import { ImageFetchError } from "../images/fromUrl.js";
import { AiAppStore, type AiClient, type AiConnection } from "./store.js";
import { ACCESS_SECONDS, AccessTokens } from "./tokens.js";

/** A request waiting on the consent page; a code waiting to be traded. */
const REQUEST_MS = 30 * 60 * 1000;
const CODE_MS = 10 * 60 * 1000;
const CIMD_MS = 60 * 60 * 1000;

/** What the consent page is about. */
interface Pending {
  id: string;
  client: ResolvedClient;
  redirectUri: string;
  state: string | null;
  challenge: string;
  until: number;
}

interface Code {
  personId: string;
  client: ResolvedClient;
  redirectUri: string;
  challenge: string;
  grants: AiGrants;
  until: number;
}

/** An app, however it identified itself. */
export interface ResolvedClient {
  id: string;
  name: string;
  redirectUris: string[];
}

/** What an access token stands for, once checked. */
export interface AiCaller {
  connection: AiConnection;
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether an app may be sent back to this address: https, or http on this computer. */
export function redirectAllowed(uri: string): boolean {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && LOOPBACK.has(url.hostname);
}

/**
 * Whether the address an app asked to be sent back to is one it registered: the same address, or
 * for an address on this computer the same but for the port, which a native app picks each time
 * (RFC 8252).
 */
export function redirectMatches(registered: string[], asked: string): boolean {
  if (registered.includes(asked)) return true;
  let url: URL;
  try {
    url = new URL(asked);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname)) return false;
  const bare = (u: URL) => `${u.protocol}//${u.hostname}${u.pathname}${u.search}`;
  return registered.some((r) => {
    try {
      const reg = new URL(r);
      return reg.protocol === "http:" && LOOPBACK.has(reg.hostname) && bare(reg) === bare(url);
    } catch {
      return false;
    }
  });
}

/** The site an address sends access to, in words: its host, or "an app on this computer". */
export function siteOf(uri: string): string {
  try {
    const url = new URL(uri);
    return LOOPBACK.has(url.hostname) ? "an app on this computer" : url.hostname;
  } catch {
    return "an unknown site";
  }
}

const s256 = (verifier: string): string =>
  createHash("sha256").update(verifier).digest("base64url");

const same = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** A client id that is the address of the app's own description (CIMD). */
const isMetadataUrl = (id: string): boolean => {
  try {
    const url = new URL(id);
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash;
  } catch {
    return false;
  }
};

const ClientMetadata = z
  .object({
    client_id: z.string(),
    client_name: z.string().trim().min(1).max(100).optional(),
    redirect_uris: z.array(z.string()).min(1).max(20),
    token_endpoint_auth_method: z.string().optional(),
  })
  .passthrough();

const Registration = z
  .object({
    redirect_uris: z.array(z.string().max(500)).min(1).max(20),
    client_name: z.string().trim().max(100).optional(),
    token_endpoint_auth_method: z.string().optional(),
  })
  .passthrough();

/** An OAuth error, answered as the specs ask: `{ error, error_description }`. */
class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

export class AiApps {
  readonly store: AiAppStore;
  readonly tokens: AccessTokens;
  /** The address apps add: Frontier's MCP endpoint. */
  readonly resource: string;
  readonly issuer: string;
  private pending = new Map<string, Pending>();
  private codes = new Map<string, Code>();
  private described = new Map<string, { client: ResolvedClient; until: number }>();

  constructor(
    private readonly server: Server,
    stateDir: string,
  ) {
    this.issuer = server.config.publicUrl.replace(/\/+$/, "");
    this.resource = `${this.issuer}/mcp`;
    this.store = new AiAppStore(stateDir, server.files);
    this.tokens = new AccessTokens(server.config.sessionKey, this.issuer, this.resource);
  }

  private sweep(): void {
    const now = Date.now();
    for (const [k, v] of this.pending) if (v.until < now) this.pending.delete(k);
    for (const [k, v] of this.codes) if (v.until < now) this.codes.delete(k);
    for (const [k, v] of this.described) if (v.until < now) this.described.delete(k);
  }

  /** The app a client id names: one registered here, or one described at its own address. */
  async client(id: string): Promise<ResolvedClient | null> {
    if (isMetadataUrl(id)) {
      const kept = this.described.get(id);
      if (kept && kept.until > Date.now()) return kept.client;
      let doc: unknown;
      try {
        doc = await this.server.imageFetcher.fetchJson(id);
      } catch (err) {
        if (err instanceof ImageFetchError) return null;
        throw err;
      }
      const parsed = ClientMetadata.safeParse(doc);
      if (!parsed.success || parsed.data.client_id !== id) return null;
      const method = parsed.data.token_endpoint_auth_method;
      if (method !== undefined && method !== "none") return null;
      const redirectUris = parsed.data.redirect_uris.filter(redirectAllowed);
      if (redirectUris.length === 0) return null;
      const client = {
        id,
        name: parsed.data.client_name ?? new URL(id).hostname,
        redirectUris,
      };
      this.described.set(id, { client, until: Date.now() + CIMD_MS });
      return client;
    }
    const stored = await this.store.client(id);
    return stored ? { id: stored.id, name: stored.name, redirectUris: stored.redirectUris } : null;
  }

  /** The connection a bearer token stands for, or null when it is not (or no longer) good. */
  async caller(token: string): Promise<AiCaller | null> {
    const claims = await this.tokens.read(token);
    if (!claims) return null;
    const connection = await this.store.connection(claims.connection);
    if (!connection || connection.epoch !== claims.epoch) return null;
    void this.store.used(connection.id).catch(() => undefined);
    return { connection };
  }

  // ---- authorize ---------------------------------------------------------------------------

  /** Checks an authorize request and keeps it for the consent page. Returns where to send the browser. */
  async authorize(query: Record<string, string | undefined>): Promise<string> {
    this.sweep();
    const clientId = query.client_id ?? "";
    const client = clientId ? await this.client(clientId) : null;
    if (!client) return "/connect?problem=unknown_app";
    const redirectUri =
      query.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0]! : "");
    if (!redirectUri || !redirectMatches(client.redirectUris, redirectUri)) {
      return "/connect?problem=wrong_return";
    }
    const back = (error: string, description: string) => {
      const url = new URL(redirectUri);
      url.searchParams.set("error", error);
      url.searchParams.set("error_description", description);
      if (query.state) url.searchParams.set("state", query.state);
      url.searchParams.set("iss", this.issuer);
      return url.toString();
    };
    if (query.response_type !== "code") {
      return back("unsupported_response_type", "Only the authorization code flow is supported.");
    }
    if (!query.code_challenge || query.code_challenge_method !== "S256") {
      return back("invalid_request", "PKCE with S256 is required.");
    }
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(query.code_challenge)) {
      return back("invalid_request", "The code challenge is not valid.");
    }
    if (query.resource !== undefined && !this.isResource(query.resource)) {
      return back("invalid_target", `This server's resource is ${this.resource}.`);
    }
    const id = randomBytes(18).toString("base64url");
    this.pending.set(id, {
      id,
      client,
      redirectUri,
      state: query.state ?? null,
      challenge: query.code_challenge,
      until: Date.now() + REQUEST_MS,
    });
    return `/connect?request=${encodeURIComponent(id)}`;
  }

  private isResource(value: string): boolean {
    const trim = (v: string) => v.replace(/\/+$/, "");
    return trim(value) === this.resource || trim(value) === this.issuer;
  }

  private request(id: string): Pending {
    this.sweep();
    const p = this.pending.get(id);
    if (!p) {
      throw new ApiError(
        "not_found",
        "This request to connect has ended. Start again from the app you were connecting.",
      );
    }
    return p;
  }

  /** What the consent page shows for a request. */
  async view(personId: string, id: string): Promise<ConnectRequestView> {
    const p = this.request(id);
    const site = siteOf(p.redirectUri);
    const before = await this.store.previousOf(personId, p.client.name, site);
    return {
      name: p.client.name,
      site,
      projects: await this.projectsOf(personId),
      current: before?.grants ?? {},
    };
  }

  private async projectsOf(personId: string) {
    const mine = await this.server.projects.of(personId);
    return mine.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      colour: p.colour,
      role: p.members.find((m) => m.personId === personId)!.role,
    }));
  }

  /**
   * Grants as asked, checked against the person's projects: only projects they are in, and write
   * only where they are a writer or an owner. Nothing left is refused.
   */
  private async checkedGrants(personId: string, asked: AiGrants): Promise<AiGrants> {
    const projects = await this.projectsOf(personId);
    const grants: AiGrants = {};
    for (const [projectId, access] of Object.entries(asked)) {
      const p = projects.find((x) => x.id === projectId);
      if (!p) throw new ApiError("no_project", "There is no project here that you can open.");
      if (access === "write" && !roleAtLeast(p.role, "writer")) {
        throw new ApiError("role_too_low", `You can only read in ${p.name}.`);
      }
      grants[projectId] = access;
    }
    if (Object.keys(grants).length === 0) {
      throw new ApiError("invalid", "Choose at least one project to allow.");
    }
    return grants;
  }

  /** The person's answer on the consent page: back to the app with a code, or with the refusal. */
  async decide(personId: string, id: string, decision: ConnectDecision): Promise<ConnectAnswer> {
    const p = this.request(id);
    const url = new URL(p.redirectUri);
    if (p.state !== null) url.searchParams.set("state", p.state);
    url.searchParams.set("iss", this.issuer);
    if (!decision.allow) {
      this.pending.delete(id);
      url.searchParams.set("error", "access_denied");
      url.searchParams.set("error_description", "The person did not allow access.");
      return { redirect: url.toString() };
    }
    const grants = await this.checkedGrants(personId, decision.grants);
    this.pending.delete(id);
    const code = randomBytes(32).toString("base64url");
    this.codes.set(code, {
      personId,
      client: p.client,
      redirectUri: p.redirectUri,
      challenge: p.challenge,
      grants,
      until: Date.now() + CODE_MS,
    });
    url.searchParams.set("code", code);
    return { redirect: url.toString() };
  }

  // ---- token -------------------------------------------------------------------------------

  async token(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.sweep();
    const text = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : undefined);
    const grant = text("grant_type");
    if (grant === "authorization_code") {
      const code = text("code") ?? "";
      const held = this.codes.get(code);
      // A code is used once, whatever happens next.
      this.codes.delete(code);
      if (!held || held.until < Date.now()) {
        throw new OAuthError("invalid_grant", "The code is unknown, used or expired.");
      }
      const clientId = text("client_id");
      if (clientId !== undefined && clientId !== held.client.id) {
        throw new OAuthError("invalid_grant", "The code was given to another app.");
      }
      if (text("redirect_uri") !== undefined && text("redirect_uri") !== held.redirectUri) {
        throw new OAuthError("invalid_grant", "The redirect address does not match.");
      }
      const verifier = text("code_verifier") ?? "";
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !same(s256(verifier), held.challenge)) {
        throw new OAuthError("invalid_grant", "The code verifier does not match.");
      }
      const person = await this.server.people.get(held.personId);
      if (!person) throw new OAuthError("invalid_grant", "The account is gone.");
      const { connection, refreshToken } = await this.store.connect({
        personId: held.personId,
        clientId: held.client.id,
        name: held.client.name,
        site: siteOf(held.redirectUri),
        grants: held.grants,
      });
      return this.issued(connection, refreshToken);
    }
    if (grant === "refresh_token") {
      const clientId = text("client_id");
      const token = text("refresh_token") ?? "";
      const found = clientId ? await this.store.refresh(clientId, token) : null;
      if (!found) throw new OAuthError("invalid_grant", "The refresh token is unknown or expired.");
      return this.issued(found.connection, found.refreshToken);
    }
    throw new OAuthError("unsupported_grant_type", "Use authorization_code or refresh_token.");
  }

  private async issued(connection: AiConnection, refreshToken: string) {
    return {
      access_token: await this.tokens.make({ connection: connection.id, epoch: connection.epoch }),
      token_type: "Bearer",
      expires_in: ACCESS_SECONDS,
      refresh_token: refreshToken,
      scope: "frontier",
    };
  }

  // ---- registration ------------------------------------------------------------------------

  async register(body: unknown): Promise<Record<string, unknown>> {
    const parsed = Registration.safeParse(body);
    if (!parsed.success) {
      throw new OAuthError("invalid_client_metadata", "redirect_uris is required.");
    }
    const method = parsed.data.token_endpoint_auth_method;
    if (method !== undefined && method !== "none") {
      throw new OAuthError(
        "invalid_client_metadata",
        "Only public clients are supported (token_endpoint_auth_method none).",
      );
    }
    const bad = parsed.data.redirect_uris.find((u) => !redirectAllowed(u));
    if (bad !== undefined) {
      throw new OAuthError(
        "invalid_redirect_uri",
        "Redirect addresses must be https, or http on localhost.",
      );
    }
    const name = parsed.data.client_name || siteOf(parsed.data.redirect_uris[0]!);
    const client: AiClient = await this.store.register(name, parsed.data.redirect_uris);
    return {
      client_id: client.id,
      client_id_issued_at: Math.floor(Date.parse(client.createdAt) / 1000),
      client_name: client.name,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    };
  }

  // ---- the person's list -------------------------------------------------------------------

  async list(personId: string): Promise<AiAppsResponse> {
    const projects = await this.projectsOf(personId);
    const views: AiConnectionView[] = (await this.store.connections(personId)).map((c) => ({
      id: c.id,
      name: c.name,
      site: c.site,
      connectedAt: c.connectedAt,
      lastUsedAt: c.lastUsedAt,
      grants: Object.entries(c.grants).flatMap(([projectId, access]) => {
        const p = projects.find((x) => x.id === projectId);
        return p ? [{ projectId, name: p.name, access }] : [];
      }),
    }));
    return { address: this.resource, connections: views };
  }

  async setGrants(personId: string, id: string, asked: AiGrants): Promise<void> {
    const grants = await this.checkedGrants(personId, asked);
    const done = await this.store.setGrants(personId, id, grants);
    if (!done) throw new ApiError("not_found", "There is no such connection.");
  }

  // ---- discovery ---------------------------------------------------------------------------

  protectedResource() {
    return {
      resource: this.resource,
      authorization_servers: [this.issuer],
      scopes_supported: ["frontier"],
      bearer_methods_supported: ["header"],
      resource_name: "Frontier",
    };
  }

  authorizationServer() {
    return {
      issuer: this.issuer,
      authorization_endpoint: `${this.issuer}/api/oauth/authorize`,
      token_endpoint: `${this.issuer}/api/oauth/token`,
      registration_endpoint: `${this.issuer}/api/oauth/register`,
      revocation_endpoint: `${this.issuer}/api/oauth/revoke`,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["frontier"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    };
  }

  /** The answer to a call without a good token: 401, saying where to sign in. */
  challenge(reply: FastifyReply, error?: "invalid_token") {
    const meta = `${this.issuer}/.well-known/oauth-protected-resource/mcp`;
    return reply
      .status(401)
      .header(
        "www-authenticate",
        `Bearer resource_metadata="${meta}", scope="frontier"${error ? `, error="${error}"` : ""}`,
      )
      .send({ error: { code: "unauthenticated", message: "Sign in to Frontier first." } });
  }
}

/** Routes that apps call from their own servers: no cookie, no browser, any origin. */
const FROM_APPS = { ...PUBLIC, fromApps: true } as const;

declare module "fastify" {
  interface FastifyContextConfig {
    /** An OAuth route that AI apps call from their own servers (stage 62): the cross-site check skips it. */
    fromApps?: boolean;
  }
}

/** True for a route that AI apps call from their servers. */
export const isFromApps = (request: FastifyRequest): boolean =>
  request.routeOptions?.config?.fromApps === true;

function sendOAuth(reply: FastifyReply, err: unknown) {
  if (err instanceof OAuthError) {
    return reply
      .status(err.status)
      .header("cache-control", "no-store")
      .send({ error: err.error, error_description: err.description });
  }
  throw err;
}

const formParser = (
  _req: FastifyRequest,
  body: string,
  done: (e: Error | null, v?: unknown) => void,
) => done(null, Object.fromEntries(new URLSearchParams(body)));

export function aiAppRoutes(app: FastifyInstance, server: Server, apps: AiApps): void {
  // Discovery, at the addresses RFC 9728 and RFC 8414 give.
  const resourceMeta = async (_req: FastifyRequest, reply: FastifyReply) =>
    reply.header("cache-control", "public, max-age=3600").send(apps.protectedResource());
  app.get("/.well-known/oauth-protected-resource", { config: PUBLIC }, resourceMeta);
  app.get("/.well-known/oauth-protected-resource/mcp", { config: PUBLIC }, resourceMeta);
  app.get("/.well-known/oauth-authorization-server", { config: PUBLIC }, async (_r, reply) =>
    reply.header("cache-control", "public, max-age=3600").send(apps.authorizationServer()),
  );

  // The browser arrives from the app; it goes on to the consent page in the web app.
  app.get("/api/oauth/authorize", { config: FROM_APPS }, async (request, reply) => {
    const query = request.query as Record<string, string | undefined>;
    return reply.redirect(await apps.authorize(query), 302);
  });

  const limited = (max: number) => ({
    ...FROM_APPS,
    rateLimit: {
      max,
      timeWindow: "1 hour",
      errorResponseBuilder: () =>
        new OAuthError("slow_down", "Too many requests. Try again later.", 429),
    },
  });

  // The app's own server calls these with a form body, as OAuth does.
  void app.register(async (oauth) => {
    oauth.addContentTypeParser(
      "application/x-www-form-urlencoded",
      { parseAs: "string", bodyLimit: 16 * 1024 },
      formParser,
    );
    oauth.post("/api/oauth/token", { config: limited(600) }, async (request, reply) => {
      try {
        const answer = await apps.token((request.body ?? {}) as Record<string, unknown>);
        return reply.header("cache-control", "no-store").send(answer);
      } catch (err) {
        return sendOAuth(reply, err);
      }
    });
    oauth.post("/api/oauth/revoke", { config: limited(120) }, async (request, reply) => {
      const token = (request.body as Record<string, unknown> | null)?.token;
      if (typeof token === "string") await apps.store.revoke(token);
      return reply.status(200).send({});
    });
    oauth.post("/api/oauth/register", { config: limited(30) }, async (request, reply) => {
      try {
        return reply
          .status(201)
          .header("cache-control", "no-store")
          .send(await apps.register(request.body));
      } catch (err) {
        return sendOAuth(reply, err);
      }
    });
  });

  // The consent page, for the person logged in.
  app.get("/api/oauth/requests/:id", async (request): Promise<ConnectRequestView> => {
    const { id } = z.object({ id: z.string().max(100) }).parse(request.params);
    return apps.view(personOf(request).id, id);
  });
  app.post("/api/oauth/requests/:id", async (request): Promise<ConnectAnswer> => {
    const { id } = z.object({ id: z.string().max(100) }).parse(request.params);
    return apps.decide(personOf(request).id, id, ConnectDecision.parse(request.body));
  });

  // Settings › AI apps.
  app.get("/api/ai-apps", async (request): Promise<AiAppsResponse> =>
    apps.list(personOf(request).id),
  );
  app.put("/api/ai-apps/:id", async (request) => {
    const { id } = z.object({ id: z.string().max(100) }).parse(request.params);
    const { grants } = AiGrantsRequest.parse(request.body);
    await apps.setGrants(personOf(request).id, id, grants);
    return apps.list(personOf(request).id);
  });
  app.delete("/api/ai-apps/:id", async (request) => {
    const { id } = z.object({ id: z.string().max(100) }).parse(request.params);
    const gone = await apps.store.disconnect(personOf(request).id, id);
    if (!gone) throw new ApiError("not_found", "There is no such connection.");
    return apps.list(personOf(request).id);
  });
  void server;
}
