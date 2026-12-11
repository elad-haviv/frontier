import { z } from "zod";
import { ProjectRole } from "./projects.js";

/**
 * AI apps (stage 62): Claude, ChatGPT, Gemini and other apps that reach Frontier through its MCP
 * connector. Each connection signs in as one person and reaches only the projects that person
 * chose for it, each read only or read and write.
 */

/** What a connection may do in one project. Left out of the grants: nothing. */
export const AiAccess = z.enum(["read", "write"]);
export type AiAccess = z.infer<typeof AiAccess>;

/** Project id to access. */
export const AiGrants = z.record(z.string(), AiAccess);
export type AiGrants = z.infer<typeof AiGrants>;

/** One project, as a connection's list shows it. */
export const AiGrantView = z.object({
  projectId: z.string(),
  name: z.string(),
  access: AiAccess,
});
export type AiGrantView = z.infer<typeof AiGrantView>;

/** `GET /api/ai-apps`: the person's connections, newest first. */
export const AiConnectionView = z.object({
  id: z.string(),
  /** The name the app gave itself: "Claude", "ChatGPT". */
  name: z.string(),
  /** The site access goes to, such as "claude.ai". */
  site: z.string(),
  connectedAt: z.string(),
  lastUsedAt: z.string().nullable(),
  grants: z.array(AiGrantView),
});
export type AiConnectionView = z.infer<typeof AiConnectionView>;

export const AiAppsResponse = z.object({
  /** The address to paste into an app. */
  address: z.string(),
  connections: z.array(AiConnectionView),
});
export type AiAppsResponse = z.infer<typeof AiAppsResponse>;

/** `PUT /api/ai-apps/:id`: new access for a connection. An empty list of grants is refused. */
export const AiGrantsRequest = z.object({ grants: AiGrants });
export type AiGrantsRequest = z.infer<typeof AiGrantsRequest>;

/** A project offered on the consent screen, with the person's role there. */
export const ConnectProject = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  colour: z.number().int(),
  role: ProjectRole,
});
export type ConnectProject = z.infer<typeof ConnectProject>;

/** `GET /api/oauth/requests/:id`: what the consent screen shows. */
export const ConnectRequestView = z.object({
  name: z.string(),
  site: z.string(),
  projects: z.array(ConnectProject),
  /** The access this app has now, when the person connected it before; empty otherwise. */
  current: AiGrants,
});
export type ConnectRequestView = z.infer<typeof ConnectRequestView>;

/** `POST /api/oauth/requests/:id`: allow with these grants, or refuse. */
export const ConnectDecision = z.discriminatedUnion("allow", [
  z.object({ allow: z.literal(true), grants: AiGrants }),
  z.object({ allow: z.literal(false) }),
]);
export type ConnectDecision = z.infer<typeof ConnectDecision>;

/** Where the browser goes next: back to the app, with a code or with the refusal. */
export const ConnectAnswer = z.object({ redirect: z.string() });
export type ConnectAnswer = z.infer<typeof ConnectAnswer>;
