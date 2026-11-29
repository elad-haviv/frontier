/**
 * Worlds, kept as working files in `<state>/worlds/<id>.json`, one per world. They are not lore:
 * not in the library, its history or its export, but they are in the backup (the state folder).
 * The server checks the envelope only; `inputs` is the World Wizard's own document.
 */
import { randomBytes } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  type CreateWorldRequest,
  type SaveWorldRequest,
  WORLD_MAX_BYTES,
  WorldId,
  WorldRecord,
} from "@frontier/schema";
import { ApiError } from "../errors.js";
import type { StateFiles } from "../state/files.js";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

function newId(): string {
  let out = "";
  while (out.length < 8) {
    for (const byte of randomBytes(8)) {
      // 252 is the largest multiple of 36 below 256, so every character is equally likely.
      if (byte < 252 && out.length < 8) out += ALPHABET[byte % 36];
    }
  }
  return out;
}

function checkSize(record: WorldRecord): void {
  if (Buffer.byteLength(JSON.stringify(record)) > WORLD_MAX_BYTES) {
    throw new ApiError("invalid", "This world is too large to keep (the limit is 3 MB).");
  }
}

export class WorldStore {
  private readonly dir: string;
  /** One change at a time per world, so the revision check and the write cannot interleave. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    stateDir: string,
    private readonly files: StateFiles,
  ) {
    this.dir = join(stateDir, "worlds");
  }

  private file(id: string): string {
    if (!WorldId.safeParse(id).success) throw new ApiError("not_found", "There is no such world.");
    return join(this.dir, `${id}.json`);
  }

  private serial<T>(id: string, work: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(id) ?? Promise.resolve()).then(work, work);
    this.queues.set(
      id,
      run.catch(() => undefined),
    );
    return run;
  }

  async get(id: string): Promise<WorldRecord | null> {
    if (!WorldId.safeParse(id).success) return null;
    return this.files.readJson(this.file(id), WorldRecord);
  }

  /** Newest first. A file that cannot be read is left out. */
  async list(): Promise<WorldRecord[]> {
    let names: string[] = [];
    try {
      names = (await readdir(this.dir)).filter((n) => /^[a-z0-9]{8}\.json$/.test(n));
    } catch {
      return [];
    }
    const all = await Promise.all(names.map((n) => this.get(n.slice(0, -5)).catch(() => null)));
    return all
      .filter((w): w is WorldRecord => w !== null)
      .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  }

  async create(body: CreateWorldRequest, now = new Date()): Promise<WorldRecord> {
    let id = newId();
    while (await this.get(id)) id = newId();
    const at = now.toISOString();
    const record: WorldRecord = {
      id,
      name: body.name,
      createdAt: at,
      updatedAt: at,
      revision: 1,
      inputs: body.inputs,
    };
    checkSize(record);
    await this.files.writeJson(this.file(id), record);
    return record;
  }

  /** Saves when `body.revision` is the stored one; otherwise `stale_revision` naming the stored one. */
  save(id: string, body: SaveWorldRequest, now = new Date()): Promise<WorldRecord> {
    return this.serial(id, async () => {
      const current = await this.get(id);
      if (!current) throw new ApiError("not_found", "There is no such world.");
      if (body.revision !== current.revision) {
        throw new ApiError(
          "stale_revision",
          "This world was changed from another device since you opened it.",
          { revision: String(current.revision) },
        );
      }
      const next: WorldRecord = {
        ...current,
        name: body.name ?? current.name,
        inputs: body.inputs,
        updatedAt: now.toISOString(),
        revision: current.revision + 1,
      };
      checkSize(next);
      await this.files.writeJson(this.file(id), next);
      return next;
    });
  }

  remove(id: string): Promise<void> {
    return this.serial(id, async () => {
      if (!(await this.get(id))) throw new ApiError("not_found", "There is no such world.");
      await this.files.remove(this.file(id));
    });
  }
}
