/**
 * File writing for /data/state. A file is written under a temporary name and then renamed, so a
 * crash cannot leave half a file. One server process is the only writer.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { ApiError } from "../errors.js";
import type { ZodType, ZodTypeDef } from "zod";

export class StateFiles {
  private listeners: (() => void)[] = [];
  private closed = false;

  /**
   * The project these files belong to is gone. From now on a write is refused, so a request that
   * was already running cannot make the project's folder again.
   */
  close(): void {
    this.closed = true;
  }

  /** Registers a function called after every write or removal. The backup uses it. */
  onChange(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  /** Says that something this store's folder holds changed, for a writer that is not this class (the AI log). */
  touch(): void {
    this.changed();
  }

  private changed(): void {
    for (const l of this.listeners) l();
  }

  /**
   * Writes a file. A `quiet` write does not tell the listeners (so does not arm the backup): for a
   * note that costs nothing if it waits for the next backup, such as when someone was last active.
   */
  async write(path: string, data: Buffer | string, quiet = false): Promise<void> {
    if (this.closed) throw new ApiError("no_project", "This project has been deleted.");
    await mkdir(dirname(path), { recursive: true });
    const temp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      await writeFile(temp, data);
      await rename(temp, path);
    } catch (err) {
      await rm(temp, { force: true });
      throw err;
    }
    if (!quiet) this.changed();
  }

  /**
   * Moves a file already written elsewhere, such as a large upload streamed to a temporary file,
   * to `path`. The two must be on the same disk.
   */
  async moveIn(path: string, from: string): Promise<void> {
    if (this.closed) throw new ApiError("no_project", "This project has been deleted.");
    await mkdir(dirname(path), { recursive: true });
    await rename(from, path);
    this.changed();
  }

  async writeJson(path: string, value: unknown, quiet = false): Promise<void> {
    await this.write(path, JSON.stringify(value, null, 2) + "\n", quiet);
  }

  /** Reads and checks a JSON file. Returns null when the file does not exist. */
  async readJson<T>(path: string, schema: ZodType<T, ZodTypeDef, unknown>): Promise<T | null> {
    if (!existsSync(path)) return null;
    return schema.parse(JSON.parse(await readFile(path, "utf8")));
  }

  async remove(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true });
    this.changed();
  }
}
