import { existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import fastifyStatic from "@fastify/static";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import secureSession from "@fastify/secure-session";
import Fastify, { type FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { AI_KEYS_HEADER } from "@frontier/schema";
import { readKeysHeader } from "./ai/keyring.js";
import { FolderTarget, S3Target } from "./backup/targets.js";
import type { Config } from "./config.js";
import { DEFAULT_BASE_URL } from "./ai/providers/index.js";
import { ApiError, settingsLink } from "./errors.js";
import { GitError } from "./git/gateway.js";
import type { FetchLimits, Resolve } from "./images/fromUrl.js";
import { tidyInvites } from "./members/tidy.js";
import { guardProjects } from "./projects/guard.js";
import { projectApp, RouteBook, type ProjectRoute } from "./projects/facade.js";
import { scopedServices } from "./projects/context.js";
import { ensureFirstProject } from "./projects/first.js";
import { ProjectRegistry } from "./projects/registry.js";
import { buildServices, type Services } from "./projects/services.js";
import { authRoutes } from "./routes/auth.js";
import { characterRoutes } from "./routes/characters.js";
import { voiceRoutes } from "./routes/voice.js";
import { chronicleRoutes } from "./routes/chronicles.js";
import { commentRoutes } from "./routes/comments.js";
import { noteRoutes } from "./routes/notes.js";
import { emailRoutes } from "./routes/email.js";
import { discoverRoutes } from "./routes/discover.js";
import { draftRoutes } from "./routes/drafts.js";
import { entryDraftRoutes } from "./routes/entryDraft.js";
import { entryRoutes } from "./routes/entries.js";
import { exportRoutes } from "./routes/export.js";
import { folderRoutes } from "./routes/folders.js";
import { graphRoutes } from "./routes/graph.js";
import { historyRoutes } from "./routes/history.js";
import { imageRoutes } from "./routes/images.js";
import { mediaRoutes, webPageRoutes } from "./routes/media.js";
import { pictureRoutes } from "./routes/pictures.js";
import { relationRoutes } from "./routes/relations.js";
import { importRoutes } from "./routes/import.js";
import { inboxRoutes } from "./routes/inbox.js";
import { keepGoingRoutes } from "./routes/keepGoing.js";
import { libraryFileRoutes } from "./routes/libraryFiles.js";
import { memberRoutes } from "./routes/members.js";
import { googleRoutes } from "./routes/google.js";
import { joinRoutes } from "./routes/join.js";
import { loreRoutes } from "./routes/lore.js";
import { loreCheckRoutes } from "./routes/loreCheck.js";
import { lookRoutes } from "./routes/looks.js";
import { studioRoutes } from "./routes/studio.js";
import { boardRoutes } from "./routes/boards.js";
import { questioningRoutes } from "./routes/questioning.js";
import { mapRoutes } from "./routes/maps.js";
import { passkeyRoutes } from "./routes/passkeys.js";
import { projectRoutes, projectsApi } from "./routes/projects.js";
import { proposalRoutes } from "./routes/proposals.js";
import { quarantineRoutes } from "./routes/quarantine.js";
import { searchRoutes } from "./routes/search.js";
import { translationRoutes } from "./routes/translations.js";
import { typeTableRoutes } from "./routes/typeTable.js";
import { artStyleRoutes } from "./routes/artStyles.js";
import { settingsRoutes } from "./routes/settings.js";
import { healthRoute, presenceRoutes, statusRoutes } from "./routes/status.js";
import { webhookRoutes } from "./routes/webhook.js";
import { writingRoutes } from "./routes/writing.js";
import { makeServer, type Server } from "./server.js";
import { decodedPath, isApiRequest, isPublicRoute } from "./auth/openness.js";
import { requirePerson } from "./auth/session.js";
import { readBuild, webRoutes } from "./web.js";
import { AiApps, aiAppRoutes, isFromApps } from "./aiApps/oauth.js";
import { pushRoutes } from "./push/routes.js";
import { AI_TICKET_HEADER, AiTickets, mcpRoutes, type AiTicket } from "./mcp/endpoint.js";
import { slugOf } from "./projects/guard.js";

export { backupSources, backupPlan, PrefixedTarget } from "./projects/services.js";
export type { Services } from "./projects/services.js";

declare module "@fastify/secure-session" {
  interface SessionData {
    /** The id of the person logged in. Sessions from before accounts said "author"; see `auth/session.ts`. */
    user: string;
    /** How the person logged in. */
    method: "password" | "passkey" | "google";
    /** The person's `sessionEpoch` when the session started or last followed a change; see `currentPerson`. */
    epoch: number;
    /** When the person logged in (milliseconds), for what asks for a recent login. */
    loginAt: number;
    /** The challenge of a passkey ceremony in progress, and when it ends. */
    challenge: { value: string; until: number };
    /**
     * A passkey registration made to join through an invitation, bound to that invitation and to
     * the name given, so the second step cannot be used for anything else.
     */
    joinChallenge: { value: string; until: number; invite: string; name: string; email: string };
    /**
     * Someone new came back from Google for an invitation: the verified profile, kept for ten
     * minutes until they click Join (`POST /api/join/:code/google`). No account exists before that.
     */
    googleJoin: {
      subject: string;
      email: string;
      name: string;
      until: number;
      /** The invitation's id, so another invitation cannot use it. */
      invite: string;
    };
    /**
     * A Google sign-in in progress: the state, nonce and PKCE verifier of this browser's request,
     * and what it is for. The cookie is encrypted and signed, so it is the "signed state".
     */
    google: {
      state: string;
      nonce: string;
      verifier: string;
      until: number;
      invite: string | null;
      returnTo: string | null;
      /** The person who asked to link Google from Settings; null for a login or a join. */
      link: string | null;
    };
  }
}

declare module "fastify" {
  interface FastifyRequest {
    /** Set on a call an AI app's tool makes (stage 62): who, and the connection's access. */
    aiTicket: AiTicket | null;
  }
}

export interface App {
  app: FastifyInstance;
  /** The first project's services (the library the server had before projects), not brought up. */
  services: Services;
  /** What belongs to the whole server. */
  server: Server;
  /** Every project route, with the role it needs: the table the guard enforces. */
  routes: ProjectRoute[];
  /** Every route the server registered, open or not. */
  allRoutes: RegisteredRoute[];
}

export interface RegisteredRoute {
  method: string;
  /** The pattern as registered, with its `:params`. */
  url: string;
  /** Declared open with `config: PUBLIC`. */
  public: boolean;
}

/** An address as it may be logged: no invitation code, no OAuth code or state. */
export function redactAddress(url: string | undefined): string {
  const path = (url ?? "").replace(
    /(\/(?:(?:api|%61pi)\/)?(?:join|confirm|reset)\/)[^/?#]+/i,
    "$1:code",
  );
  // Each query parameter's name is read as the server reads it, decoded, so `%69nvite=` is
  // caught as surely as `invite=`.
  return path.replace(/([?&])([^=&#]*)=([^&#]*)/g, (whole, sep: string, name: string) =>
    SECRET_PARAMS.has(decodedName(name)) ? `${sep}${name}=:redacted` : whole,
  );
}

const SECRET_PARAMS = new Set(["invite", "code", "state", "returnto", "m"]);

function decodedName(name: string): string {
  try {
    return decodeURIComponent(name.replace(/\+/g, " ")).toLowerCase();
  } catch {
    return name.toLowerCase();
  }
}

/** The origin of a Referer, or undefined when there is none or it can't be read. */
function originOf(referer: string | undefined): string | undefined {
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return "null";
  }
}

const THIRTY_DAYS = 30 * 24 * 60 * 60;

/**
 * The cache rule for a built file, by its path in the build: what names the other files is read
 * again each time, files whose names carry their hash are kept, and the icons for a day.
 */
function cacheRule(file: string): string | null {
  if (file === "index.html" || file === "manifest.webmanifest") return "no-cache";
  if (file.startsWith("assets/")) return "public, max-age=31536000, immutable";
  if (file.startsWith("icons/")) return "public, max-age=86400";
  return null;
}

export interface BuildOptions {
  /** Used by tests to watch Git commands. */
  onGitCommand?: (args: readonly string[]) => void;
  logger?: boolean;
  /** Where the log lines go when `logger` is on; the standard output when not given. Tests read it. */
  logStream?: { write(line: string): void };
  /** How long after a change the backup runs. Tests shorten it. */
  backupDelayMs?: number;
  /** How long a note from outside is kept from AI features. Tests shorten it. */
  settleMs?: number;
  /** Stands in for the network in tests of the AI provider. */
  fetch?: typeof fetch;
  /** Folder of the built web app. When it holds a build, the server also serves the interface. */
  webDir?: string;
  /** Stands in for DNS when tests take an image from a web address. */
  resolveHost?: Resolve;
  /** Shorter limits for taking an image from a web address, for tests. */
  imageFetchLimits?: Partial<FetchLimits>;
}

/** Builds the server. The caller decides when to clone, sync and listen. */
export async function buildApp(config: Config, options: BuildOptions = {}): Promise<App> {
  const server = makeServer(config, {
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
    ...(options.imageFetchLimits ? { imageFetchLimits: options.imageFetchLimits } : {}),
  });
  const target =
    config.backup.kind === "local"
      ? new FolderTarget(config.backup.dir)
      : new S3Target(config.backup.s3);
  server.registry = new ProjectRegistry((record) =>
    buildServices(server, record, {
      target,
      ...(options.onGitCommand ? { onGitCommand: options.onGitCommand } : {}),
      ...(options.backupDelayMs !== undefined ? { backupDelayMs: options.backupDelayMs } : {}),
      ...(options.settleMs !== undefined ? { settleMs: options.settleMs } : {}),
    }),
  );

  // AI keys are never kept here: each request brings the person's own (see ai/keyring.ts). Keys an
  // earlier version stored in the settings file are deleted now, and the web app says so once.
  const keysRemoved = await server.settings.removeStoredKeys(new Date(), config.unusedKeyVars);
  server.keysRemoved = keysRemoved ?? (await server.settings.read())?.ai.keysRemoved ?? null;

  const first = await ensureFirstProject(server);
  // Links whose maker stopped being an owner, and uses cut off half way, are dealt with before the
  // first request.
  await tidyInvites(server);
  const services = await server.registry.adopt(first);
  // AI apps (stage 62): Frontier's own sign-in for them, and the tickets their tools' calls carry.
  server.aiApps = new AiApps(server, join(config.dataDir, "state"));
  const tickets = new AiTickets();

  // Coolify's proxy sits in front, so the client address and protocol come from its headers.
  // AI keys arrive in a request header. They are taken off the request before anything else sees
  // it, and redacted from any log line as well, in case a request is ever logged whole.
  const app = Fastify({
    trustProxy: true,
    logger: options.logger
      ? {
          ...(options.logStream ? { stream: options.logStream } : {}),
          redact: [
            "req.headers.authorization",
            "req.headers.cookie",
            `req.headers["${AI_KEYS_HEADER}"]`,
            "req.body.key",
          ],
          // An invitation code is a secret until it is used: it is not written to the log, in the
          // address of the join page, nor in the query of the Google sign-in routes.
          serializers: {
            req: (req) => ({
              method: req.method,
              url: redactAddress(req.url),
              host: req.host,
              remoteAddress: req.ip,
              ...(req.socket?.remotePort !== undefined
                ? { remotePort: req.socket.remotePort }
                : {}),
            }),
          },
        }
      : false,
  });
  // A person removed from a project (or given another role) loses what they have open there (but
  // the request making the change is answered), and a person who is no longer an owner has no
  // invitation links waiting.
  server.projects.watchMembers(async (projectId, personId) => {
    server.live.cut(projectId, personId);
    // Their unsaved changes are kept for 30 days if they left, and nobody is told they are reading.
    // (A project that is not open has no clock to start: its next opening starts it.)
    const open = await server.registry.peek(projectId);
    if (open) {
      const role = server.projects.roleOfSync(projectId, personId);
      if (role === null) open.presence.forget(personId);
      await open.drafts
        .memberChanged(personId, role)
        .catch((err: unknown) => app.log.error({ err }, "Could not note a change of member"));
      // What others are told about them (a notice, a dot, who is reading) follows their role.
      open.status.presenceChanged();
    }
    if (server.projects.roleOfSync(projectId, personId) === "owner") return;
    try {
      await server.invites.cancelBy(projectId, personId);
    } catch (err) {
      // The link is also refused when it is used, because its maker is no longer an owner.
      app.log.error(
        { err },
        "Could not cancel the invitations of a person who is no longer an owner",
      );
    }
  });
  readKeysHeader(app);
  server.mail.logTo(app.log);
  // A failed AI call is written to the server's log too, or production shows only a bare 502.
  server.ai.logFailuresTo(app.log);

  // Keep the unparsed body: the webhook signature is computed over the exact bytes sent.
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (request, body, done) => {
    (request as typeof request & { rawBody?: Buffer }).rawBody = body as Buffer;
    if ((body as Buffer).length === 0) return done(null, null);
    try {
      done(null, JSON.parse((body as Buffer).toString("utf8")));
    } catch {
      done(new ApiError("invalid", "The request body is not valid JSON."));
    }
  });

  await app.register(secureSession, {
    key: config.sessionKey,
    cookieName: "frontier_session",
    expiry: THIRTY_DAYS,
    cookie: {
      path: "/",
      httpOnly: true,
      secure: config.publicUrl.startsWith("https://"),
      sameSite: "lax",
      maxAge: THIRTY_DAYS,
    },
  });
  await app.register(rateLimit, { global: false });
  // One file per upload, up to 25 MB; the Media library's upload takes more for films (stage 73).
  await app.register(multipart, { limits: { fileSize: 25 * 1024 * 1024, files: 1 } });

  app.addHook("onClose", async () => {
    // A member's last-active note is written without the request waiting; let it land first.
    await server.mail.settled();
    await server.projects.settled();
    await server.registry.closeAll();
  });

  app.decorateRequest("person", null);
  app.decorateRequest("aiTicket", null);
  // Every route is recorded as it is registered, so the tests can check each one.
  const registered: RegisteredRoute[] = [];
  app.addHook("onRoute", (route) => {
    for (const method of [route.method].flat())
      registered.push({ method, url: route.url, public: route.config?.public === true });
  });
  // A request that changes something, sent by a browser from another site (a page that makes the
  // browser post to this server with the person's cookie), is refused. The browser says where a
  // request comes from in `Sec-Fetch-Site`: `cross-site` is never ours, and `same-site` (another
  // address of the same domain) only when its Origin is the app's own. Without the header (tests,
  // scripts, GitHub's webhook) nothing is known, and the request goes on as it always did.
  const ownOrigin = new URL(config.publicUrl).origin;
  app.addHook("onRequest", async (request) => {
    if (request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS")
      return;
    if (!isApiRequest(request)) return;
    // AI apps call the sign-in routes from their own servers, with no cookie to misuse.
    if (isFromApps(request)) return;
    const site = request.headers["sec-fetch-site"];
    if (site === undefined) {
      // An older browser that does not say: what it does send, Origin or else Referer, must be
      // our own when there is one. Scripts and webhooks send neither and go on as before.
      const from = request.headers.origin ?? originOf(request.headers.referer);
      if (from === undefined || from === ownOrigin) return;
      throw new ApiError("not_allowed", "This request came from another site, so it was refused.");
    }
    if (site === "same-origin" || site === "none") return;
    if (site === "same-site" && request.headers.origin === ownOrigin) return;
    throw new ApiError("not_allowed", "This request came from another site, so it was refused.");
  });
  // The login check decides from the route the router matched, never from the raw address (which
  // may be percent-encoded): the API is closed unless the route says `config: PUBLIC`, and so is
  // anything under `/api` that matched no route.
  app.addHook("onRequest", async (request) => {
    if (!isApiRequest(request) || isPublicRoute(request)) return;
    // A call a connected AI app's tool makes (stage 62): made inside this process with a ticket
    // that lives only as long as the call. It acts as the person, on a project route only.
    const ticketId = request.headers[AI_TICKET_HEADER];
    if (ticketId !== undefined) {
      const ticket = typeof ticketId === "string" ? tickets.get(ticketId) : undefined;
      const person = ticket ? await server.people.get(ticket.personId) : null;
      if (!ticket || !person) throw new ApiError("unauthenticated", "Log in first.");
      request.person = person;
      request.aiTicket = ticket;
      request.keysHolder.person = person.id;
      if (slugOf(request) === null) {
        throw new ApiError("not_allowed", "AI apps reach a project's routes only.");
      }
      return;
    }
    const person = await requirePerson(request, server.people);
    request.keysHolder.person = person.id;
  });

  // Which build this server carries, for reading logs and the browser's network panel.
  const build = readBuild(options.webDir);
  app.log.info({ build: build.build }, "Serving build");

  // Stage 66: a voice call goes from the browser straight to the provider (WebRTC's offer to
  // OpenAI, a WebSocket to Google and xAI), so their addresses may be reached; nothing else may.
  const voiceHosts = (["google", "openai", "xai"] as const)
    .map((kind) => new URL(config.providerUrls[kind] ?? DEFAULT_BASE_URL[kind]))
    .flatMap((u) => [u.origin, `${u.protocol === "http:" ? "ws:" : "wss:"}//${u.host}`])
    .join(" ");
  // Stage 78: a 3D model's pictures are read out of the file through blob: addresses, and its
  // meshopt decoder is WebAssembly; 'wasm-unsafe-eval' allows that and no script from text.
  app.addHook("onSend", async (request, reply) => {
    // An interactive page (stage 73) carries its own policy: a sandbox, on its own files only.
    const webPage = request.routeOptions.config?.webPage;
    if (webPage && reply.statusCode < 400) {
      reply.header("x-content-type-options", "nosniff");
      reply.header("referrer-policy", "no-referrer");
      return;
    }
    reply.header(
      "content-security-policy",
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
        `media-src 'self' blob:; connect-src 'self' blob: ${voiceHosts}; worker-src 'self'; manifest-src 'self'; ` +
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    if (isApiRequest(request)) reply.header("frontier-build", build.build);
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "no-referrer");
  });

  app.setErrorHandler((error: unknown, _request, reply) => {
    const send = (
      status: number,
      code: string,
      message: string,
      extra: Record<string, string> = {},
    ) => reply.status(status).send({ error: { code, message, ...extra } });
    if (error instanceof ApiError)
      return send(error.status, error.code, error.message, {
        ...settingsLink(error),
        ...error.extra,
      });
    if (error instanceof ZodError) {
      const first = error.issues[0];
      return send(
        400,
        "invalid",
        first ? `${first.path.join(".") || "request"}: ${first.message}` : "Invalid request.",
      );
    }
    if (error instanceof GitError) {
      if (error.code === "git_busy") return send(503, "git_busy", error.message);
      if (error.code === "main_moved") return send(409, "main_moved", error.message);
      if (error.code === "push_failed") return send(502, "push_failed", error.message);
      return send(500, "merge_failed", error.message);
    }
    const e = error as { statusCode?: number; message?: string };
    if (e.statusCode === 429)
      return send(429, "rate_limited", "Too many attempts. Wait 15 minutes and try again.");
    if (e.statusCode !== undefined && e.statusCode >= 400 && e.statusCode < 500) {
      return send(e.statusCode, "invalid", e.message ?? "Invalid request.");
    }
    app.log.error(error);
    return send(500, "merge_failed", "The server hit an unexpected error.");
  });

  const webDir = options.webDir;
  const serveWeb = webDir !== undefined && existsSync(join(webDir, "index.html"));
  if (serveWeb) {
    // One route per built file, but for the two that `webRoutes` answers itself. The plugin sets
    // no cache header; `cacheRule` does.
    await app.register(fastifyStatic, {
      root: webDir,
      wildcard: false,
      globIgnore: ["sw.js", "build.json"],
      cacheControl: false,
      setHeaders: (res, path) => {
        const rule = cacheRule(relative(webDir, path).split(sep).join("/"));
        if (rule) res.setHeader("cache-control", rule);
      },
    });
    webRoutes(app, { webDir, serviceWorker: config.serviceWorker, build });
  }

  app.setNotFoundHandler((request, reply) => {
    // The interface handles its own addresses: any page address gets the app, which then routes.
    // What is the API's is decided on the decoded path, as the router read it.
    const path = decodedPath(request.url);
    if (serveWeb && request.method === "GET" && !isApiRequest(request) && path !== "/health") {
      return reply.header("cache-control", "no-cache").sendFile("index.html");
    }
    return reply
      .status(404)
      .send({ error: { code: "not_found", message: "There is nothing at this address." } });
  });

  // The project routes: written once against one `Services`, registered once for every project
  // under `/api/p/:project`, and at their old addresses for devices on the previous web build.
  const book = new RouteBook();
  guardProjects(app, server, book);
  const forProject = projectApp(app, book);
  const s = scopedServices(server);
  entryRoutes(forProject, s);
  graphRoutes(forProject, s);
  relationRoutes(forProject, s);
  draftRoutes(forProject, s);
  imageRoutes(forProject, s);
  mediaRoutes(forProject, s);
  pictureRoutes(forProject, s);
  inboxRoutes(forProject, s);
  proposalRoutes(forProject, s);
  quarantineRoutes(forProject, s);
  mapRoutes(forProject, s);
  chronicleRoutes(forProject, s);
  libraryFileRoutes(forProject, s);
  folderRoutes(forProject, s);
  loreRoutes(forProject, s);
  loreCheckRoutes(forProject, s);
  studioRoutes(forProject, s);
  boardRoutes(forProject, s);
  lookRoutes(forProject, s);
  questioningRoutes(forProject, s);
  entryDraftRoutes(forProject, s);
  keepGoingRoutes(forProject, s);
  writingRoutes(forProject, s);
  commentRoutes(forProject, s);
  noteRoutes(forProject, s);
  characterRoutes(forProject, s);
  voiceRoutes(forProject, s);
  discoverRoutes(forProject, s);
  exportRoutes(forProject, s);
  importRoutes(forProject, s);
  historyRoutes(forProject, s);
  searchRoutes(forProject, s);
  translationRoutes(forProject, s);
  typeTableRoutes(forProject, s);
  statusRoutes(forProject, s);
  presenceRoutes(forProject, s);
  // The project's own routes have no alias: `DELETE /api/project` must not exist.
  projectRoutes(projectApp(app, book, { aliases: false }), s);
  memberRoutes(projectApp(app, book, { aliases: false }), s);

  // What belongs to the whole server, or to the person.
  authRoutes(app, server);
  passkeyRoutes(app, server);
  joinRoutes(app, server);
  googleRoutes(app, server);
  emailRoutes(app, server);
  settingsRoutes(app, server);
  artStyleRoutes(app, server);
  projectsApi(app, server);
  aiAppRoutes(app, server, server.aiApps);
  pushRoutes(app, server);
  mcpRoutes(app, server, server.aiApps, tickets);
  healthRoute(app, server);
  webPageRoutes(app, server);
  webhookRoutes(app, server);

  return { app, services, server, routes: book.routes, allRoutes: registered };
}
