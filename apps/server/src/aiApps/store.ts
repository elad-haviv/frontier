/**
 * AI apps (stage 62): the apps that registered with Frontier's sign-in, and each person's
 * connections. One file in the server's state folder, written whole after each change. Refresh
 * tokens are kept only as hashes, so the file (and its backups) holds nothing that signs anyone in.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import { z } from "zod";
import { AiGrants } from "@frontier/schema";
import type { StateFiles } from "../state/files.js";

/** How long a refresh token lasts from its last use. */
export const REFRESH_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
/** A refresh token just replaced still works this long, for an app that retries a refresh. */
const GRACE_MS = 2 * 60 * 1000;

const AiClient = z.object({
  id: z.string(),
  name: z.string(),
  redirectUris: z.array(z.string()).min(1),
  createdAt: z.string(),
});
export type AiClient = z.infer<typeof AiClient>;

const Hashed = z.object({ hash: z.string(), until: z.string() });

const AiConnection = z.object({
  id: z.string(),
  personId: z.string(),
  clientId: z.string(),
  name: z.string(),
  site: z.string(),
  grants: AiGrants,
  /** Rises when access changes, so access tokens made before it stop working. */
  epoch: z.number().int(),
  connectedAt: z.string(),
  lastUsedAt: z.string().nullable(),
  refresh: Hashed,
  /** The refresh token this one replaced, for its short grace. */
  previous: Hashed.nullable(),
});
export type AiConnection = z.infer<typeof AiConnection>;

const AiAppsFile = z.object({
  version: z.literal(1).default(1),
  clients: z.array(AiClient).default([]),
  connections: z.array(AiConnection).default([]),
});
type AiAppsFile = z.infer<typeof AiAppsFile>;

/** At most this many registered apps are kept; the oldest unused ones go first. */
const MOST_CLIENTS = 500;

export const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("base64url");

export const newToken = (prefix: string): string =>
  `${prefix}_${randomBytes(32).toString("base64url")}`;

const sameHash = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export class AiAppStore {
  private readonly path: string;
  private held: AiAppsFile | null = null;
  private turn: Promise<unknown> = Promise.resolve();
  /** Last-used times not yet written; written at most once a minute per connection. */
  private lastWritten = new Map<string, number>();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.path = join(stateDir, "ai-apps.json");
  }

  private async read(): Promise<AiAppsFile> {
    if (!this.held) {
      this.held = (await this.files.readJson(this.path, AiAppsFile)) ?? AiAppsFile.parse({});
    }
    return this.held;
  }

  /** Runs changes one after another, and writes the file after each. */
  private change<T>(work: (file: AiAppsFile) => T, quiet = false): Promise<T> {
    const next = this.turn.then(async () => {
      const file = await this.read();
      const result = work(file);
      await this.files.writeJson(this.path, file, quiet);
      return result;
    });
    this.turn = next.catch(() => undefined);
    return next;
  }

  async client(id: string): Promise<AiClient | null> {
    return (await this.read()).clients.find((c) => c.id === id) ?? null;
  }

  /** Registers an app (dynamic client registration). */
  register(name: string, redirectUris: string[]): Promise<AiClient> {
    return this.change((file) => {
      const client: AiClient = {
        id: `app_${randomBytes(16).toString("base64url")}`,
        name,
        redirectUris,
        createdAt: this.now().toISOString(),
      };
      file.clients.push(client);
      if (file.clients.length > MOST_CLIENTS) {
        const used = new Set(file.connections.map((c) => c.clientId));
        const spare = file.clients.filter((c) => !used.has(c.id));
        const drop = new Set(spare.slice(0, file.clients.length - MOST_CLIENTS).map((c) => c.id));
        file.clients = file.clients.filter((c) => !drop.has(c.id));
      }
      return client;
    });
  }

  async connections(personId: string): Promise<AiConnection[]> {
    return (await this.read()).connections
      .filter((c) => c.personId === personId)
      .sort((a, b) => b.connectedAt.localeCompare(a.connectedAt));
  }

  async connection(id: string): Promise<AiConnection | null> {
    return (await this.read()).connections.find((c) => c.id === id) ?? null;
  }

  /**
   * The same app connected again by the same person: the app's name and site match. Its access is
   * shown as the starting choice, and the new connection takes its place.
   */
  async previousOf(personId: string, name: string, site: string): Promise<AiConnection | null> {
    return (
      (await this.read()).connections.find(
        (c) => c.personId === personId && c.name === name && c.site === site,
      ) ?? null
    );
  }

  /** A new connection, replacing the person's earlier one for the same app. Returns its refresh token. */
  connect(input: {
    personId: string;
    clientId: string;
    name: string;
    site: string;
    grants: AiGrants;
  }): Promise<{ connection: AiConnection; refreshToken: string }> {
    return this.change((file) => {
      const now = this.now();
      const refreshToken = newToken("frt");
      const connection: AiConnection = {
        id: randomBytes(9).toString("base64url"),
        personId: input.personId,
        clientId: input.clientId,
        name: input.name,
        site: input.site,
        grants: input.grants,
        epoch: 0,
        connectedAt: now.toISOString(),
        lastUsedAt: null,
        refresh: {
          hash: hashToken(refreshToken),
          until: new Date(now.getTime() + REFRESH_DAYS * DAY).toISOString(),
        },
        previous: null,
      };
      file.connections = file.connections.filter(
        (c) => !(c.personId === input.personId && c.name === input.name && c.site === input.site),
      );
      file.connections.push(connection);
      return { connection, refreshToken };
    });
  }

  /**
   * Trades a refresh token for a new one (rotation). The token just replaced is still taken for a
   * short while, answered with a fresh token as well. Null when the token is unknown or spent.
   */
  refresh(
    clientId: string,
    token: string,
  ): Promise<{ connection: AiConnection; refreshToken: string } | null> {
    const hash = hashToken(token);
    return this.change((file) => {
      const now = this.now();
      const at = now.getTime();
      const connection = file.connections.find(
        (c) =>
          c.clientId === clientId &&
          ((sameHash(c.refresh.hash, hash) && Date.parse(c.refresh.until) > at) ||
            (c.previous !== null &&
              sameHash(c.previous.hash, hash) &&
              Date.parse(c.previous.until) > at)),
      );
      if (!connection) return null;
      const refreshToken = newToken("frt");
      const isCurrent = sameHash(connection.refresh.hash, hash);
      connection.previous = isCurrent
        ? { hash: connection.refresh.hash, until: new Date(at + GRACE_MS).toISOString() }
        : connection.previous;
      connection.refresh = {
        hash: hashToken(refreshToken),
        until: new Date(at + REFRESH_DAYS * DAY).toISOString(),
      };
      return { connection: { ...connection }, refreshToken };
    });
  }

  /** New access for a connection: tokens made before stop working. Null when it is not the person's. */
  setGrants(personId: string, id: string, grants: AiGrants): Promise<AiConnection | null> {
    return this.change((file) => {
      const c = file.connections.find((x) => x.id === id && x.personId === personId);
      if (!c) return null;
      c.grants = grants;
      c.epoch += 1;
      return { ...c };
    });
  }

  /** Ends a connection. False when it is not the person's. */
  disconnect(personId: string, id: string): Promise<boolean> {
    return this.change((file) => {
      const before = file.connections.length;
      file.connections = file.connections.filter((c) => !(c.id === id && c.personId === personId));
      return file.connections.length < before;
    });
  }

  /** Ends the connection a refresh token belongs to (token revocation). */
  revoke(token: string): Promise<void> {
    const hash = hashToken(token);
    return this.change((file) => {
      file.connections = file.connections.filter((c) => !sameHash(c.refresh.hash, hash));
    }).then(() => undefined);
  }

  /** Every connection of a person, when their account goes. */
  forget(personId: string): Promise<void> {
    return this.change((file) => {
      file.connections = file.connections.filter((c) => c.personId !== personId);
    }).then(() => undefined);
  }

  /** Notes that a connection was used; written at most once a minute, quietly. */
  async used(id: string): Promise<void> {
    const at = this.now().getTime();
    if (at - (this.lastWritten.get(id) ?? 0) < 60_000) return;
    this.lastWritten.set(id, at);
    await this.change((file) => {
      const c = file.connections.find((x) => x.id === id);
      if (c) c.lastUsedAt = new Date(at).toISOString();
    }, true);
  }
}
