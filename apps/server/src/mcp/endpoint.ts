/**
 * Frontier's MCP endpoint (stage 62): `POST /mcp`, the Streamable HTTP transport of the Model
 * Context Protocol, without sessions. Each request carries an access token from Frontier's own
 * sign-in (`aiApps/oauth.ts`); each JSON-RPC message is answered in the response body as JSON.
 * Nothing streams and the server never calls the app, so no session or event stream is kept.
 */
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { roleAtLeast, type ProjectRole } from "@frontier/schema";
import { z } from "zod/v4";
import type { AiApps } from "../aiApps/oauth.js";
import type { AiConnection } from "../aiApps/store.js";
import type { Server } from "../server.js";
import { INSTRUCTIONS } from "./guide.js";
import {
  TOOLS as READ_TOOLS,
  ToolError,
  ToolPicture,
  toolList,
  type ToolContext,
  type ToolProject,
} from "./tools.js";
import { BOARD_TOOLS } from "./boardTools.js";
import { IMAGE_TOOLS } from "./imageTools.js";
import { MAP_TOOLS } from "./mapTools.js";
import { NAME_TOOLS } from "./nameTools.js";
import { NOTE_TOOLS } from "./noteTools.js";
import { STUDIO_TOOLS } from "./studioTools.js";
import { WRITE_TOOLS } from "./writeTools.js";

const TOOLS = [
  ...READ_TOOLS,
  ...WRITE_TOOLS,
  ...NAME_TOOLS,
  ...NOTE_TOOLS,
  ...IMAGE_TOOLS,
  ...MAP_TOOLS,
  ...STUDIO_TOOLS,
  ...BOARD_TOOLS,
];

/** Protocol versions this server speaks, newest first. */
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/** The header that carries a call's ticket inside the server (never accepted from outside). */
export const AI_TICKET_HEADER = "x-frontier-ai-ticket";

/** What one internal call is allowed: who, and which projects at which access. */
export interface AiTicket {
  personId: string;
  connection: AiConnection;
}

/**
 * Tickets for the calls a tool makes to the project routes. Each is random, lives only while its
 * call runs, and is only ever put on a request made with `app.inject`, inside this process.
 */
export class AiTickets {
  private held = new Map<string, AiTicket>();

  issue(ticket: AiTicket): string {
    const id = randomBytes(32).toString("base64url");
    this.held.set(id, ticket);
    return id;
  }

  get(id: string): AiTicket | undefined {
    return this.held.get(id);
  }

  drop(id: string): void {
    this.held.delete(id);
  }
}

/**
 * The role an AI app has in a project: the person's own, but never above what the connection was
 * given (read: a reader; write: at most a writer, never an owner). Null when it was given nothing.
 */
export function cappedRole(
  connection: AiConnection,
  projectId: string,
  role: ProjectRole,
): ProjectRole | null {
  const access = connection.grants[projectId];
  if (!access) return null;
  if (access === "read") return "reader";
  return roleAtLeast(role, "writer") ? "writer" : role;
}

interface Message {
  jsonrpc?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
}

const rpcError = (id: unknown, code: number, message: string) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});

export function mcpRoutes(
  app: FastifyInstance,
  server: Server,
  apps: AiApps,
  tickets: AiTickets,
): void {
  const projectsOf = async (connection: AiConnection): Promise<ToolProject[]> => {
    const mine = await server.projects.of(connection.personId);
    return mine.flatMap((p) => {
      const role = p.members.find((m) => m.personId === connection.personId)?.role;
      const access = connection.grants[p.id];
      if (!role || !access) return [];
      return [{ id: p.id, slug: p.slug, name: p.name, access, role }];
    });
  };

  const contextFor = async (connection: AiConnection): Promise<ToolContext> => ({
    projects: await projectsOf(connection),
    appName: connection.name,
    upload: async (project, path, file) => {
      const ticket = tickets.issue({ personId: connection.personId, connection });
      const boundary = `----frontier${Math.random().toString(16).slice(2)}`;
      const head = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name.replace(/"/g, "")}"\r\nContent-Type: ${file.type}\r\n\r\n`,
      );
      const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
      try {
        const res = await app.inject({
          method: "POST",
          url: `/api/p/${encodeURIComponent(project.slug)}${path}`,
          payload: Buffer.concat([head, file.bytes, tail]),
          headers: {
            [AI_TICKET_HEADER]: ticket,
            "content-type": `multipart/form-data; boundary=${boundary}`,
          },
        });
        const json = res.body ? (JSON.parse(res.body) as unknown) : null;
        if (res.statusCode >= 400) {
          const message =
            (json as { error?: { message?: string } } | null)?.error?.message ??
            `Frontier answered ${res.statusCode}.`;
          throw new ToolError(message);
        }
        return json;
      } finally {
        tickets.drop(ticket);
      }
    },
    bytes: async (project, path, query) => {
      const ticket = tickets.issue({ personId: connection.personId, connection });
      try {
        const res = await app.inject({
          method: "GET",
          url: `/api/p/${encodeURIComponent(project.slug)}${path}`,
          ...(query ? { query } : {}),
          headers: { [AI_TICKET_HEADER]: ticket },
        });
        if (res.statusCode >= 400) throw new ToolError(`Frontier answered ${res.statusCode}.`);
        return res.rawPayload;
      } finally {
        tickets.drop(ticket);
      }
    },
    call: async (project, method, path, options = {}) => {
      const ticket = tickets.issue({ personId: connection.personId, connection });
      try {
        const res = await app.inject({
          method,
          url: `/api/p/${encodeURIComponent(project.slug)}${path}`,
          ...(options.query ? { query: options.query } : {}),
          ...(options.body !== undefined
            ? {
                payload: JSON.stringify(options.body),
                headers: { [AI_TICKET_HEADER]: ticket, "content-type": "application/json" },
              }
            : { headers: { [AI_TICKET_HEADER]: ticket } }),
        });
        const text = res.body;
        let json: unknown = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = text;
        }
        if (res.statusCode >= 400) {
          const message =
            (json as { error?: { message?: string } } | null)?.error?.message ??
            `Frontier answered ${res.statusCode}.`;
          throw new ToolError(message);
        }
        return json;
      } finally {
        tickets.drop(ticket);
      }
    },
  });

  const handle = async (m: Message, connection: AiConnection): Promise<unknown | null> => {
    const isRequest = m.id !== undefined && m.id !== null;
    if (typeof m.method !== "string") {
      // A response from the app (we ask it nothing), or nonsense.
      return isRequest ? rpcError(m.id, -32600, "Invalid request.") : null;
    }
    if (!isRequest) return null; // notifications: initialized, cancelled…
    const params = (m.params ?? {}) as Record<string, unknown>;
    const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
    switch (m.method) {
      case "initialize": {
        const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
        return ok({
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "frontier", title: "Frontier", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return ok({});
      case "tools/list":
        return ok({ tools: toolList(TOOLS) });
      case "resources/list":
        return ok({ resources: [] });
      case "resources/templates/list":
        return ok({ resourceTemplates: [] });
      case "prompts/list":
        return ok({ prompts: [] });
      case "tools/call": {
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) return rpcError(m.id, -32602, `Unknown tool: ${String(params.name)}`);
        const parsed = tool.input.safeParse(params.arguments ?? {});
        if (!parsed.success) {
          return ok({
            content: [
              { type: "text", text: `Invalid arguments: ${z.prettifyError(parsed.error)}` },
            ],
            isError: true,
          });
        }
        try {
          const ctx = await contextFor(connection);
          const result = await tool.run(parsed.data as Record<string, unknown>, ctx);
          if (result instanceof ToolPicture) {
            const note =
              typeof result.note === "string" ? result.note : JSON.stringify(result.note);
            return ok({
              content: [
                { type: "image", data: result.png.toString("base64"), mimeType: "image/png" },
                { type: "text", text: note },
              ],
            });
          }
          const text = typeof result === "string" ? result : JSON.stringify(result);
          return ok({ content: [{ type: "text", text }] });
        } catch (err) {
          if (err instanceof ToolError) {
            return ok({ content: [{ type: "text", text: err.message }], isError: true });
          }
          app.log.error({ err, tool: tool.name }, "An MCP tool failed");
          return ok({
            content: [
              { type: "text", text: "Frontier hit an unexpected error running this tool." },
            ],
            isError: true,
          });
        }
      }
      default:
        return rpcError(m.id, -32601, `Method not found: ${m.method}`);
    }
  };

  const authenticated = async (request: FastifyRequest, reply: FastifyReply) => {
    const header = request.headers.authorization ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(header);
    if (!match) {
      apps.challenge(reply);
      return null;
    }
    const caller = await apps.caller(match[1]!);
    if (!caller) {
      apps.challenge(reply, "invalid_token");
      return null;
    }
    return caller.connection;
  };

  app.post(
    "/mcp",
    // Room for an image an app sends as data (add_image): 25 MB as base64.
    { config: { public: true, fromApps: true }, bodyLimit: 36 * 1024 * 1024 },
    async (request, reply) => {
      const connection = await authenticated(request, reply);
      if (!connection) return reply;
      const body = request.body as Message | Message[] | null;
      if (body === null || typeof body !== "object") {
        return reply.status(400).send(rpcError(null, -32700, "Parse error."));
      }
      const messages = Array.isArray(body) ? body : [body];
      const answers = (await Promise.all(messages.map((m) => handle(m, connection)))).filter(
        (a) => a !== null,
      );
      if (answers.length === 0) return reply.status(202).send();
      return reply
        .header("cache-control", "no-store")
        .send(Array.isArray(body) ? answers : answers[0]);
    },
  );

  // No event stream and no sessions: the app is told so, as the transport allows.
  const notHere = async (request: FastifyRequest, reply: FastifyReply) => {
    const connection = await authenticated(request, reply);
    if (!connection) return reply;
    return reply.status(405).header("allow", "POST").send();
  };
  app.get("/mcp", { config: { public: true, fromApps: true } }, notHere);
  app.delete("/mcp", { config: { public: true, fromApps: true } }, notHere);
}
